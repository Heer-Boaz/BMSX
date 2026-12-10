import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

test('Studio assistant evaluates the selected live IRQ frame in the Terminal and leaves the game stopped', async t => {
	const evaluations: Record<string, any> = {};
	const assistant = new ScriptedAssistant([async turn => {
		const { target } = await turn.value('studio_runtime_status', {});
		const frameReference = async () => {
			const { inspection } = await turn.value('studio_inspect_runtime', { target });
			return (await turn.value('studio_read_runtime_stack', { inspection, start: 0, count: 100 })).frames[0].reference;
		};
		const frame = await frameReference();
		evaluations.evaluate = await turn.value('studio_evaluate_frame', { target, frame,
			source: 'frame_original = flags; flags = flags + 16; return flags, frame_original, nil, false' });
		evaluations.expired = await turn.call('studio_evaluate_frame', { target, frame, source: 'flags' });
		evaluations.error = await turn.value('studio_evaluate_frame', { target, frame: await frameReference(),
			source: 'flags = flags + 16; error("frame failure")' });
		evaluations.read = await turn.value('studio_evaluate_frame', { target, frame: await frameReference(), source: 'return flags, frame_original' });
	}]);
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, runtime, frame, until, cycles } = f;
	await f.waitForTestFrame();
	f.harness.openLuaSource('cart.lua'); await frame();
	await f.runPaletteCommand('View: Codex Assistant'); await f.runMenuCommand('pause');
	const resource = { contextId: ide.sources.currentBlua32Media.cartridge!.sourceContextId, path: 'cartlib/irq.lua' };
	const line = ide.sources.catalog.resolveLuaSource(resource)!.record.src.split('\n').findIndex(text => text.includes('local pending = flags')) + 1;
	ide.debugger.breakpoints.toggle(resource, line);
	const continued = ide.debuggerExecution.resume('continue', 'workbench');
	await until(() => continued.result !== undefined, 'frame tools: source IRQ stop');
	const stop = ide.debugger.source.stop!, cpu = runtime.machine.cpu;
	const exceptionDepth = cpu.readExceptionReturnFrameDepth(), pcs = Array.from({ length: cpu.getFrameDepth() }, (_, index) => cpu.readFramePc(index));
	check(exceptionDepth >= 0, 'frame tools: active IRQ is retained');
	await f.runPaletteCommand('View: Codex Assistant');
	await submitAssistantText(f, 'Inspect the current IRQ frame.');
	await until(() => assistant.turns.length === 1 && ide.editor.assistant.state === 'ready', 'frame tools: conversation finishes real Terminal evaluations');
	check(ide.debugger.source.stop === stop && cpu.readExceptionReturnFrameDepth() === exceptionDepth
		&& cpu.activeThread.frameDepth === pcs.length && pcs.every((pc, index) => cpu.readFramePc(index) === pc),
		'frame tools: no ancestor or IRQ has executed while evaluating the selected frame');
	const held = cycles(); await frame(); await frame();
	check(cycles() === held && ide.luaEvaluation.active === undefined, 'frame tools: the conversation leaves the game stopped');
	assistant.verify();
	const { evaluate, expired, error, read } = evaluations;
	assert.equal(evaluate.context, 'frame'); assert.equal(evaluate.status, 'completed');
	assert.equal(Number(evaluate.values[0]), Number(evaluate.values[1]) + 16);
	assert.deepEqual(evaluate.values.slice(2), ['nil', 'false']);
	assert.equal(expired.success, false); assert.match(expired.text, /expired/);
	assert.equal(error.status, 'lua-error'); assert.deepEqual(error.values, ['frame failure']);
	assert.equal(Number(read.values[0]), Number(evaluate.values[1]) + 32, 'writes before Lua error remain real');
});
