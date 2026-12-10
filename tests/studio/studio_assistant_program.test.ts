import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { DiskWorkspaceRecordProvider } from '../../ide/node/workspace_records';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant, type ScriptedTurn } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';
import { TEST_STUDIO_CARTRIDGE_CONTEXT_ID } from '../helpers/studio_source_contexts';
import { afterTest } from '../helpers/test_cleanup';

/** The authored workspace, with one source read held while armed. */
class HeldWorkspace extends DiskWorkspaceRecordProvider {
	public armed = false;
	public readonly held = Promise.withResolvers<void>();
	public readonly release = Promise.withResolvers<void>();
	private async hold(): Promise<void> {
		if (!this.armed) return;
		this.armed = false; this.held.resolve(); await this.release.promise;
	}
	public override async read(path: string) { await this.hold(); return super.read(path); }
	public override async readDirectory(path: string) { await this.hold(); return super.readDirectory(path); }
}

test('Studio assistant: reviewed source fix is saved, installed, executed and independently retested', async t => {
	const r: Record<string, any> = {};
	const images: Record<string, readonly string[]> = {};
	let target: string;
	const scope = (tests: any) => tests.roots.flatMap((root: any) => root.modules).flatMap((module: any) => module.cases).find((item: any) => item.name === 'installed_probe').scope;
	const cart = (sources: any[]) => sources.find(item => item.contextId === TEST_STUDIO_CARTRIDGE_CONTEXT_ID && item.path === 'cart.lua');
	const installedCart = (sources: any[]) => sources.find(item => item.domain === 0 && item.path === 'cart.lua');
	const capture = async (turn: ScriptedTurn, id: string) => {
		const result = await turn.call('studio_capture_game', { target });
		assert.equal(result.success, true, result.text);
		images[id] = result.images!;
		return JSON.parse(result.text);
	};
	const assistant = new ScriptedAssistant([async turn => {
		target = (await turn.value('studio_runtime_status', {})).target;
		const run = await turn.value('studio_start_test_run', { scope: scope(await turn.value('studio_list_tests', {})) });
		r.failureWait = await turn.value('studio_wait_test_run', { run: run.run });
		r.failure = await turn.value('studio_read_test_result', { result: r.failureWait.cases[0].result });
		const read = await turn.value('studio_read_source', { resource: cart(await turn.value('studio_list_sources', {})).resource });
		await turn.value('studio_propose_edits', { title: 'Repair installed probe', files: [{ receipt: read.receipt,
			edits: [{ offset: read.source.indexOf('return 1 end'), deleteLength: 12, expectedText: 'return 1 end', text: 'return 2 end' }] }] });
	}, async turn => {
		r.readApplied = await turn.value('studio_read_source', { resource: cart(await turn.value('studio_list_sources', {})).resource });
		r.save = await turn.value('studio_save_source', { receipt: r.readApplied.receipt });
		r.savedStatus = await turn.value('studio_read_source_status', { receipt: r.readApplied.receipt });
		r.oldSource = await turn.value('studio_read_debug_source', { source: installedCart(await turn.value('studio_list_debug_sources', { target })).source });
		r.reboot = await turn.value('studio_reboot_runtime', { target });
		const installed = installedCart(await turn.value('studio_list_debug_sources', { target }));
		r.installedSource = await turn.value('studio_read_debug_source', { source: installed.source });
		await turn.value('studio_set_breakpoints', { source: installed.source,
			lines: [r.installedSource.text.split('\n').findIndex((line: string) => line === '\tworld.update()') + 1] });
		r.execute = await turn.value('studio_resume_debugger', { target, mode: 'continue' });
		r.evaluate = await turn.value('studio_evaluate_lua', { target, context: 'cart', source: 'return codex_install_probe()' });
		r.image = await capture(turn, 'image');
		await turn.value('studio_set_breakpoints', { source: installed.source, lines: [] });
		r.advance = await turn.value('studio_step_frames', { target, direction: 'forward', count: 120 });
		r.visibleImage = await capture(turn, 'visible');
		const rerun = await turn.value('studio_start_test_run', { scope: scope(await turn.value('studio_list_tests', {})) });
		r.rerunWait = await turn.value('studio_wait_test_run', { run: rerun.run });
		r.rerunResult = await turn.value('studio_read_test_result', { result: r.rerunWait.cases[0].result });
		turn.say(`Reboot: ${r.reboot.result.status}. Unchanged scenario rerun: ${r.rerunWait.state}.`);
	}, async turn => {
		await turn.value('studio_runtime_status', {});
		await turn.call('studio_reboot_runtime', { target });
	}, async turn => {
		r.afterCancel = await turn.value('studio_runtime_status', {});
	}], { handle: {
		// This provider ends the running turn when asked to stop.
		interrupt: (_command, assistant) => { assistant.active!.complete('interrupted'); return undefined; },
	} });
	// Disposable authored fixture inputs, not edits to the checkout or a replacement runtime.
	const initial = (await readFile('carts/studio_test/cart.lua', 'utf8')).replace('function new_game()', 'function codex_install_probe() return 1 end\n\nfunction new_game()');
	let workspace!: HeldWorkspace;
	const f = await createNodeStudioFixture(t, { assistant,
		prepare: async root => {
			await writeFile(join(root, 'carts/studio_test/cart.lua'), initial);
			await writeFile(join(root, 'tests/carts/studio_test/studio_assert.lua'), `return { kind = 'integration', tests = {
	installed_probe = function(t)
		t:wait_until('cart probe', function() return type(codex_install_probe) == 'function' end, 120)
		assert(codex_install_probe() == 2, 'installed probe must return 2')
	end,
} }`);
		},
		workspace: root => workspace = new HeldWorkspace(root),
	});
	afterTest(t, () => workspace.release.resolve());
	const { ide, until, cycles, harness, frame, press } = f;
	await f.waitForTestFrame();
	harness.openLuaSource('cart.lua'); await frame();
	const mainTab = ide.editor.editorParts.activeGroup.model.activeTab, main = harness.getActiveEditorDocument().model;
	const original = main.buffer.getText(), oldMedia = ide.sources.currentBlua32Media, before = cycles();
	await f.runPaletteCommand('View: Codex Assistant');
	const view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant pane required');
	const conversation = ide.editor.assistant;
	await submitAssistantText(f, 'Run installed_probe and inspect its failure. Read cart.lua and propose the source fix for review. Do not save or install yet.');
	await until(() => conversation.state === 'ready' && conversation.entries.some(entry => entry.proposal !== undefined), 'program: reproduce failure and offer canonical-source repair');
	const proposal = conversation.entries.find(entry => entry.proposal !== undefined)!.proposal!;
	check(main.buffer.getText() === original && !main.dirty && cycles() === before && ide.sources.currentBlua32Media === oldMedia,
		'failure reproduction and proposal do not change the authoring machine');
	await f.click(view.turnActions.items.find(item => item.command === 'assistant.review')!.bounds);
	const review = ide.editor.editorParts.activeGroup.model.activeTab; if (review.kind !== 'workspace_edit_review') throw new Error('Shared review required');
	await frame();
	await f.click(review.actionBar.items.find(item => item.command === 'workspaceEditReview.apply')!.bounds);
	check(proposal.state === 'applied' && main.dirty && main.lastSavedSource === original, 'visible Apply does not Save or install');
	await f.clickTab(view.id);
	await submitAssistantText(f, 'Save the reviewed fix, Reboot, verify the installed code and rerun the unchanged test.');
	await until(() => assistant.turns.length === 2 && conversation.state === 'ready', 'program: Save, actual install/reset, execution, image and independent rerun finish');
	check(!main.dirty && ide.sources.currentBlua32Media !== oldMedia && ide.editor.isActive,
		'Reboot installs without closing the conversation');
	check(ide.luaEvaluation.lastResult?.result?.status === 'completed' && ide.scenarioRuns.results.runs[0].state === 'passed',
		'actual Terminal completion and scenario result belong to their separate owners');
	await f.clickTab(view.id); await frame();
	const media = ide.sources.currentBlua32Media, position = cycles(), latest = ide.boots.latestOperation;
	workspace.armed = true;
	await submitAssistantText(f, 'Reboot again; I will stop it during source preparation.');
	await until(() => ide.boots.latestOperation !== latest && ide.boots.latestOperation?.status === 'reading-sources', 'program: real Reboot source IO is pending');
	await workspace.held.promise;
	const pending = ide.boots.latestOperation!;
	await f.clickTab(mainTab.id); await press('ControlLeft', 'Home');
	await f.clipboard.writeText('-- typed during cancelled preparation\n'); await press('ControlLeft', 'KeyV');
	await f.clickTab(view.id);
	await f.click(view.turnActions.items.find(item => item.command === 'assistant.stop')!.bounds);
	await until(() => conversation.state === 'ready', 'program: visible Stop retires the accepted Reboot before installation');
	check(pending.result?.status === 'cancelled' && !pending.result.installed && !pending.result.reset, 'Stop is an actual cancelled operation, not hidden feedback');
	workspace.release.resolve(); await ide.runtimeTasks.join();
	await submitAssistantText(f, 'Read the last Reboot outcome without starting another operation.');
	await until(() => assistant.turns.length === 4 && conversation.state === 'ready', 'program: next prompt observes cancellation through the shared Boot owner');
	check(cycles() === position && ide.sources.currentBlua32Media === media && main.dirty, 'late IO cannot reset the target, install or erase newer edits');

	assistant.verify();
	assert.equal(assistant.connects, 1); assert.equal(assistant.commands.filter(command => command.type === 'interrupt').length, 1);
	assert.equal(r.failureWait.state, 'failed'); assert.match(r.failure.failures[0].message, /installed probe must return 2/);
	assert.equal(r.save.status, 'saved'); assert.deepEqual(r.save.persistence, { status: 'workspace' });
	assert.equal(r.savedStatus.dirty, false); assert.equal(r.savedStatus.runtime, 'pending');
	assert.equal(r.oldSource.text, initial);
	assert.deepEqual(r.reboot.result, { status: 'reset', installed: true, reset: true });
	assert.equal(r.reboot.capturedDocuments.find((item: any) => item.path === 'cart.lua').version, r.readApplied.version);
	assert.equal(r.installedSource.text, initial.replace('return 1 end', 'return 2 end'));
	assert.equal(r.execute.status, 'stopped'); assert.equal(r.execute.reason, 'breakpoint');
	assert.equal(r.evaluate.status, 'completed'); assert.deepEqual(r.evaluate.values, ['2']);
	assert.equal(images.image.length, 1); assert.ok(images.image[0].startsWith('data:image/png;base64,'));
	assert.equal(r.image.view, 'completed-game-before-crt-and-host-overlays');
	assert.equal(r.advance.status, 'completed'); assert.equal(r.advance.completedFrames, 120);
	assert.equal(r.visibleImage.observation.cycles, r.advance.after.cycles);
	assert.ok(r.visibleImage.published.cycles > r.image.published.cycles);
	const png = PNG.sync.read(Buffer.from(images.visible[0].slice('data:image/png;base64,'.length), 'base64'));
	assert.deepEqual([png.width, png.height], [256, 192]);
	assert.ok(png.data.some((byte, index) => index % 4 !== 3 && byte !== 0), 'explicit stepping produces visible game content, not the first black boot frame');
	assert.equal(r.rerunWait.state, 'passed'); assert.equal(r.rerunResult.source, r.failure.source, 'the test was not weakened to pass');
	assert.deepEqual(r.afterCancel.boot.result, { status: 'cancelled', reason: 'interrupted', installed: false, reset: false });
	assert.notEqual(r.afterCancel.boot.operation, r.reboot.operation);
	assert.equal(await readFile(join(f.root, 'carts/studio_test/cart.lua'), 'utf8'), r.installedSource.text);
});
