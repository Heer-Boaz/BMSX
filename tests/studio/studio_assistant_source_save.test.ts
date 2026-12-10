import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DiskWorkspaceRecordProvider } from '../../ide/node/workspace_records';
import type { WorkspaceRecord } from '../../ide/workspace/record_provider';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant, type ScriptedTurn } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';
import { TEST_STUDIO_CARTRIDGE_CONTEXT_ID } from '../helpers/studio_source_contexts';
import { afterTest } from '../helpers/test_cleanup';

/** The authored workspace, with one write of cart.lua held while armed. */
class HeldWorkspace extends DiskWorkspaceRecordProvider {
	public armed = false;
	public readonly held = Promise.withResolvers<void>();
	public readonly release = Promise.withResolvers<void>();
	public override async write(path: string, record: WorkspaceRecord, overwrite: boolean, expectedSource?: string | null) {
		if (this.armed && path === 'carts/studio_test/cart.lua') { this.armed = false; this.held.resolve(); await this.release.promise; }
		return super.write(path, record, overwrite, expectedSource);
	}
}

test('Studio assistant: reviewed source Save has real, separate persistence and installation evidence', async t => {
	const r: Record<string, any> = {};
	const read = async (turn: ScriptedTurn, phase: string) => {
		const sources = await turn.value('studio_list_sources', {});
		const reads = r[`read-${phase}`] = await Promise.all(['cart.lua', 'res/data/studio_source.yaml'].map(path => turn.value('studio_read_source',
			{ resource: sources.find((resource: any) => resource.contextId === TEST_STUDIO_CARTRIDGE_CONTEXT_ID && resource.path === path).resource })));
		r[`status-${phase}`] = await Promise.all(reads.map((read: any) => turn.value('studio_read_source_status', { receipt: read.receipt })));
		return reads;
	};
	const assistant = new ScriptedAssistant([async turn => {
		const reads = await read(turn, 'before');
		await turn.value('studio_propose_edits', { title: 'Review source Save', files: reads.map((read: any, index: number) => ({ receipt: read.receipt,
			edits: [{ offset: 0, deleteLength: 0, expectedText: '', text: index === 0 ? '-- reviewed Lua save\n' : '# reviewed canonical save 🐉\r\n' }] })) });
	}, async turn => {
		const [lua, yaml] = await read(turn, 'applied');
		r.saveYaml = await turn.value('studio_save_source', { receipt: yaml.receipt });
		r.yamlSaved = await turn.value('studio_read_source_status', { receipt: yaml.receipt });
		await turn.call('studio_save_source', { receipt: lua.receipt });
	}, async turn => { await read(turn, 'retired'); }, async turn => { await read(turn, 'manual'); }], { handle: {
		// This provider ends the running turn when asked to stop.
		interrupt: (_command, assistant) => { assistant.active!.complete('interrupted'); return undefined; },
	} });
	let workspace!: HeldWorkspace;
	const f = await createNodeStudioFixture(t, { assistant, workspace: root => workspace = new HeldWorkspace(root) });
	afterTest(t, () => workspace.release.resolve());
	const { ide, until, cycles, frame, press, harness, runPaletteCommand } = f;
	await f.waitForTestFrame();
	harness.openLuaSource('cart.lua'); await frame();
	const mainTab = ide.editor.editorParts.activeGroup.model.activeTab, main = harness.getActiveEditorDocument().model;
	const original = main.buffer.getText(), media = ide.sources.currentBlua32Media, stoppedAt = cycles();
	await runPaletteCommand('View: Codex Assistant');
	const view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant required');
	const conversation = ide.editor.assistant;
	await submitAssistantText(f, 'Read Lua and canonical YAML. Propose comments for my review, without applying or installing.');
	await until(() => conversation.state === 'ready' && conversation.entries.some(entry => entry.proposal !== undefined), 'source Save: the assistant proposes exact source edits');
	const proposal = conversation.entries.find(entry => entry.proposal !== undefined)!.proposal!;
	const yamlEdit = proposal.files.find(file => file.kind === 'edit' && file.model.mode === 'yaml')!;
	if (yamlEdit.kind !== 'edit') throw new Error('Existing YAML source edit required');
	const yaml = yamlEdit.model;
	const originalYaml = yaml.buffer.getText();
	check(main.buffer.getText() === original && !main.dirty && !yaml.dirty && ide.textFileSaves.latestOperation(main) === undefined,
		'a proposal is neither Apply nor Save');
	await f.click(view.turnActions.items.find(item => item.command === 'assistant.review')!.bounds);
	const review = ide.editor.editorParts.activeGroup.model.activeTab; if (review.kind !== 'workspace_edit_review') throw new Error('Shared review required');
	await frame();
	await f.click(review.actionBar.items.find(item => item.command === 'workspaceEditReview.apply')!.bounds);
	check(proposal.state === 'applied' && main.dirty && yaml.dirty && main.lastSavedSource === original && yaml.lastSavedSource === originalYaml
		&& ide.sources.currentBlua32Media === media && ide.textFileSaves.latestOperation(main) === undefined
		&& ide.textFileSaves.latestOperation(yaml) === undefined, 'Apply changes working copies without saving or installing');
	workspace.armed = true;
	await f.clickTab(view.id);
	await submitAssistantText(f, 'Read fresh receipts and status. Save YAML, then Save my edited Lua. Do not install code.');
	await until(() => ide.textFileSaves.latestOperation(main) !== undefined, 'source Save: conversation admits the actual Lua write');
	await workspace.held.promise;
	const operation = ide.textFileSaves.latestOperation(main)!;
	check(operation.result === undefined && !yaml.dirty && main.dirty, 'Save is pending until its project acknowledgement arrives');
	await f.clickTab(mainTab.id); await press('ControlLeft', 'Home');
	await f.clipboard.writeText('-- later typing\n'); await press('ControlLeft', 'KeyV');
	await f.clickTab(view.id);
	await f.click(view.turnActions.items.find(item => item.command === 'assistant.stop')!.bounds);
	await until(() => conversation.state === 'ready', 'source Save: visible Stop retires the pending tool reply');
	check(operation.result === undefined, 'Stop does not fabricate Save success or undo the accepted write');
	workspace.release.resolve();
	await until(() => operation.result !== undefined, 'source Save: accepted write finishes after its prompt');
	check(operation.result!.status === 'saved' && main.dirty && main.lastSavedSource === operation.snapshot.source,
		'acknowledgement belongs to the captured source, not later typing');
	await submitAssistantText(f, 'Inspect fresh source and the historical Save result. Do not save the newer typing yet.');
	await until(() => assistant.turns.length === 3 && conversation.state === 'ready', 'source Save: later prompt sees the ordinary owner acknowledgement');
	await f.clickTab(mainTab.id); await press('ControlLeft', 'KeyS');
	await until(() => ide.textFileSaves.latestOperation(main) !== operation && !main.dirty, 'source Save: ordinary Ctrl+S saves the newer revision');
	await f.clickTab(view.id);
	await submitAssistantText(f, 'Read fresh status after my ordinary Ctrl+S. Distinguish persistence from runtime installation.');
	await until(() => assistant.turns.length === 4 && conversation.state === 'ready', 'source Save: conversation observes the manual Save');
	check(cycles() === stoppedAt && ide.sources.currentBlua32Media === media && !f.execution.userPaused,
		'review and Lua/YAML Save never execute or install the authoring target, nor change the user pause request');

	assistant.verify();
	assert.equal(assistant.connects, 1); assert.equal(assistant.commands.filter(command => command.type === 'interrupt').length, 1);
	const [beforeLua, beforeYaml] = r['status-before'], [appliedLua, appliedYaml] = r['status-applied'];
	assert.equal(beforeLua.runtime, 'applied'); assert.equal(beforeLua.dirty, false);
	assert.equal(appliedLua.runtime, 'pending'); assert.equal(appliedLua.dirty, true);
	assert.equal(beforeYaml.runtime, 'applied'); assert.equal(beforeYaml.dirty, false);
	assert.equal(appliedYaml.runtime, 'pending'); assert.equal(appliedYaml.dirty, true);
	assert.equal(r.saveYaml.status, 'saved'); assert.deepEqual(r.saveYaml.persistence, { status: 'workspace' });
	assert.deepEqual(r.saveYaml.application, { status: 'not-requested' });
	assert.equal(r.yamlSaved.dirty, false); assert.equal(r.yamlSaved.runtime, 'pending');
	const retired = r['status-retired'][0], manual = r['status-manual'][0];
	assert.equal(retired.dirty, true); assert.equal(retired.latestSave.matchesCurrentSource, false);
	assert.equal(retired.latestSave.result.status, 'saved'); assert.deepEqual(retired.latestSave.result.persistence, { status: 'workspace' });
	assert.equal(manual.dirty, false); assert.equal(manual.latestSave.matchesCurrentSource, true); assert.equal(manual.runtime, 'pending');
	assert.notEqual(manual.latestSave.operation, retired.latestSave.operation);
	const mainText = main.buffer.getText(), yamlText = yaml.buffer.getText();
	for (const [path, text] of [['cart.lua', mainText], ['res/data/studio_source.yaml', yamlText]]) {
		assert.equal(await readFile(join(f.root, 'carts/studio_test', path), 'utf8'), text, 'actual project file contains acknowledged source bytes');
	}
	assert.equal(mainText, '-- later typing\n-- reviewed Lua save\n' + await readFile('carts/studio_test/cart.lua', 'utf8'));
	assert.equal(yamlText, '# reviewed canonical save 🐉\r\n' + await readFile('carts/studio_test/res/data/studio_source.yaml', 'utf8'));
});
