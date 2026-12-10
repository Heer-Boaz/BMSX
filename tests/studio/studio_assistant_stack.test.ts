import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

test('Studio assistant reads actual stopped cart frames, locals, upvalues and statics, then continues in the Terminal', async t => {
	const r: Record<string, any> = {};
	const assistant = new ScriptedAssistant([async turn => {
		const { target } = await turn.value('studio_runtime_status', {});
		r.evaluate = await turn.value('studio_evaluate_lua', { target, context: 'session',
			source: 'local world = getglobal("cartlib__world__world"); return world.active_definition_view("codex-stack-probe")' });
		r.inspection = await turn.value('studio_inspect_runtime', { target });
		r.stack = await turn.value('studio_read_runtime_stack', { inspection: r.inspection.inspection, start: 0, count: 100 });
		r.scopes = await turn.value('studio_read_frame_scopes', { frame: r.stack.frames[0].reference });
		const read = (reference: string, count: number) => turn.value('studio_read_runtime_values', { reference, start: 0, count });
		r.locals = await read(r.scopes.scopes[0].reference, 100);
		r.created = await read(r.locals.entries.find((entry: any) => entry.key.display === 'created').value.reference, 1000);
		r.upvalues = await read(r.scopes.scopes[1].reference, 100);
		r.statics = await read(r.scopes.scopes.find((scope: any) => scope.kind === 'statics').reference, 1000);
		r.ramFrame = await turn.value('studio_read_frame_scopes', { frame: r.stack.frames.find((frame: any) => frame.kind === 'instruction').reference });
		r.continue = await turn.value('studio_control_lua', { target, evaluation: r.evaluate.id, action: 'continue' });
		r.expired = await turn.call('studio_read_frame_scopes', { frame: r.stack.frames[0].reference });
		r.after = await turn.value('studio_runtime_status', {});
		r.foreign = await turn.call('studio_read_runtime_stack', { inspection: `${r.inspection.inspection}/foreign`, start: 0, count: 1 });
		turn.say(`Observed ${r.stack.total} frames; the Terminal call ${r.continue.status}.`);
	}]);
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, runtime, frame, until, cycles, harness } = f;
	await f.waitForTestFrame();
	const resource = { contextId: ide.sources.currentBlua32Media.cartridge!.sourceContextId, path: 'cartlib/world/world.lua' };
	const lines = ide.sources.catalog.resolveLuaSource(resource)!.record.src.split('\n');
	const declaration = lines.findIndex(line => line.includes('function world.active_definition_view('));
	const line = lines.findIndex((text, index) => index > declaration && text.includes('active_definition_views[definition_id] = created')) + 1;
	harness.openLuaSource(resource.path); await frame();
	const sourceInput = ide.editor.editorParts.activeGroup.model.activeTab;
	if (sourceInput.kind !== 'code_editor') throw new Error('Source editor required');
	const model = harness.getActiveEditorDocument().model;
	model.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- stack locations must still name installed code\n' }]);
	const version = model.version, media = ide.sources.currentBlua32Media;
	await f.runPaletteCommand('View: Codex Assistant');
	await f.runMenuCommand('pause');
	ide.debugger.breakpoints.toggle(resource, line);
	check(ide.debugger.breakpoints.bindings.pcs[1].size !== 0, 'stack tools: breakpoint bound to installed code');
	await submitAssistantText(f, 'Call active_definition_view in the real Lua Terminal, inspect its stopped stack, then continue.');
	await until(() => ide.debugger.source.stop !== undefined && ide.luaEvaluation.active !== undefined, 'stack tools: actual cart method breakpoint');
	const stoppedAt = cycles(), heap = runtime.machine.cpu.luaHeap.usedBytes();
	const inspection = ide.inspection.open();
	const stopped = inspection.readStack(0, 100);
	const method = stopped.frames[0];
	check(method.kind === 'source' && method.resource.path === resource.path && method.line === line, 'installed source owns stop location');
	const scopes = inspection.frameScopes(method.reference).scopes;
	const locals = inspection.read(scopes[0].reference!, 0, scopes[0].count!);
	check(locals.entries.some(entry => entry.key.display === 'definition_id' && entry.value.kind === 'string'), 'actual function argument is inspectable');
	check(locals.entries.some(entry => entry.key.display === 'created' && entry.value.kind === 'table'), 'actual method local table is inspectable');
	const statics = scopes.find(scope => scope.kind === 'statics')!;
	const staticValues = inspection.read(statics.reference!, 0, statics.count!);
	const storage = staticValues.entries.find(entry => entry.key.display === 'cartlib_render_commands')!;
	if (storage.value.kind !== 'address') throw new Error('Static storage must be a linked address, not a register or guessed number');
	const staticAddress = storage.value.address;
	check(cycles() === stoppedAt && runtime.machine.cpu.luaHeap.usedBytes() === heap, 'stack/scopes reads neither execute nor allocate guest state');
	await frame();
	check(sourceInput.context.executionStopRow === null && model.version === version && model.dirty,
		'dirty authored source cannot receive a fabricated installed-code stop highlight');
	ide.debugger.breakpoints.toggle(resource, line);
	await until(() => ide.editor.assistant.state === 'ready', 'stack tools: the assistant reads scopes and continues');
	assert.throws(() => inspection.frameScopes(method.reference), /expired/, 'continued execution expires the same stop-scoped handles used by ordinary Studio');
	check(model.version === version && model.dirty && ide.sources.currentBlua32Media === media && f.execution.userPaused,
		'inspection and continuation preserve unsaved source, installed code and independent pause');
	const completedAt = cycles();
	for (let index = 0; index < 6; index++) await frame();
	check(cycles() === completedAt, 'Terminal continuation does not resume gameplay');

	assistant.verify();
	assert.equal(assistant.commands.filter(command => command.type === 'start').length, 1);
	assert.equal(r.evaluate.status, 'paused');
	assert.equal(r.inspection.stop.reason, 'breakpoint');
	assert.equal(r.inspection.cycles, stoppedAt);
	assert.equal(r.stack.origin, 'current-cpu'); assert.equal(r.stack.source, 'installed');
	assert.equal(r.stack.frames[0].resource.path, 'cartlib/world/world.lua');
	assert.equal(r.stack.frames[0].line, line);
	assert.equal(r.stack.frames[0].pc, r.inspection.stop.pc);
	assert.equal(r.stack.frames[0].domain, 0); assert.equal(r.stack.frames[0].inlineDepth, 0);
	const entry = (values: any, name: string) => values.entries.find((entry: any) => entry.key.display === name);
	assert.equal(entry(r.locals, 'definition_id').value.display, 'codex-stack-probe');
	assert.equal(entry(r.locals, 'created').value.kind, 'table');
	assert.equal(entry(r.locals, 'created').isConst, true);
	assert.equal(entry(r.locals, 'definition_id').isConst, false);
	assert.equal(entry(r.locals, 'space_order'), undefined, 'uninitialized binding has no scope yet');
	assert.equal(entry(r.created, 'definition_id').value.display, 'codex-stack-probe');
	assert.equal(entry(r.upvalues, 'empty_object_bucket').value.kind, 'table');
	assert.equal(entry(r.upvalues, 'empty_object_bucket').isConst, true);
	const unusedConstant = entry(r.upvalues, 'clear_color');
	assert.equal(unusedConstant.isConst, true);
	assert.deepEqual(unusedConstant.value, { kind: 'unavailable', reason: 'no-live-location', display: '<no live location>' },
		'the conversation sees an uncaptured lexical constant, not a missing name or a fabricated guest value');
	assert.ok(r.created.entries.every((entry: object) => !Object.hasOwn(entry, 'isConst')), 'table fields do not inherit binding immutability');
	const linked = entry(r.statics, 'cartlib_render_commands');
	assert.equal(linked.isConst, true); assert.equal(linked.value.kind, 'address');
	assert.equal(linked.value.address, staticAddress, 'conversation and ordinary inspection share the exact linked address');
	assert.equal(Number(linked.value.display), staticAddress, 'address display never rounds word bits');
	assert.deepEqual(entry(r.statics, 'studio_test_record').value, { kind: 'type', display: '<struct studio_test_record>' });
	assert.deepEqual(r.ramFrame.scopes, [
		{ kind: 'locals', status: 'function-unmapped' }, { kind: 'upvalues', status: 'function-unmapped' },
		{ kind: 'statics', status: 'function-unmapped' },
	]);
	assert.equal(r.continue.status, 'completed');
	assert.equal(r.after.stop, undefined, 'a continued target never advertises an earlier source stop');
	assert.equal(r.expired.success, false); assert.match(r.expired.text, /expired/);
	assert.equal(r.foreign.success, false); assert.match(r.foreign.text, /current suspended inspection/);
});
