import test from 'node:test';
import assert from 'node:assert/strict';
import type { WorkspaceRecord } from '../../ide/workspace/record_provider';
import { asInteger } from '../../machine/ts/machine/cpu/values/value';
import { startStudio, type StudioFlow } from '../helpers/studio_flow';
import { MemoryWorkspaceFiles } from '../helpers/workspace_files';

// Contract 12: no lost work. Each flow types into the real editor and reads the result
// from the workspace files, as a user would find it on disk.

const VALUE = 'carts/edit_restart_test/value.lua', ENTRY = 'carts/edit_restart_test/entry.lua';

/** A workspace whose next write can be made to fail, or to wait until released. */
class SlowWorkspace extends MemoryWorkspaceFiles {
	public failing = false;
	public held: PromiseWithResolvers<void> | undefined;
	public readonly arrived = Promise.withResolvers<void>();
	public override async write(path: string, record: WorkspaceRecord, overwrite: boolean): Promise<void> {
		if (this.failing) throw new Error('disk full');
		if (this.held !== undefined) { this.arrived.resolve(); await this.held.promise; }
		return super.write(path, record, overwrite);
	}
}

async function booted(f: StudioFlow) {
	await f.until(() => f.tasks.ready && asInteger(f.guest.global('edit_restart_new_game_count')) === 1, 'the cart reaches its main loop');
}

/** Open a source of the cart and put the caret at its start. */
async function open(f: StudioFlow, path: string) {
	f.harness.openLuaSource(path); await f.frame();
	await f.clickTab(f.ide.editor.editorParts.activeGroup.model.activeTab.id);
	await f.press('ControlLeft', 'Home');
	return f.harness.getActiveEditorDocument().model;
}

async function type(f: StudioFlow, text: string) {
	await f.clipboard.writeText(text);
	await f.press('ControlLeft', 'KeyV');
}

const file = (f: StudioFlow, path: string) => f.files.records.get(path)!.contents;
const tabs = (f: StudioFlow) => f.ide.editor.editorParts.activeGroup.model.tabs.map(tab => tab.title);
const isOpen = (f: StudioFlow, path: string) => tabs(f).some(label => label.includes(path.slice(path.lastIndexOf('/') + 1)));

// One started Studio runs these steps in order; each step leaves its documents saved.
test('saving, undoing and closing documents', async t => {
	const files = new SlowWorkspace('workspace');
	const f = await startStudio(t, { cart: 'edit_restart_test', files });
	await booted(f);

	await t.test('Save writes the file; a failed write and typing during a write stay unsaved', async () => {
		const model = await open(f, 'value.lua'), original = file(f, VALUE);

		await type(f, '-- first\n');
		assert.equal(model.dirty, true); assert.equal(file(f, VALUE), original, 'typing does not write');
		await f.press('ControlLeft', 'KeyS');
		await f.until(() => !model.dirty, 'Save finishes');
		assert.equal(file(f, VALUE), '-- first\n' + original);

		files.failing = true;
		await type(f, '-- second\n');
		await f.press('ControlLeft', 'KeyS');
		await f.until(() => f.ide.textFileSaves.latestOperation(model)?.result !== undefined, 'the failed Save finishes');
		assert.notEqual(f.ide.textFileSaves.latestOperation(model)!.result!.status, 'saved');
		assert.equal(model.dirty, true, 'a failed write leaves the document unsaved');
		assert.equal(file(f, VALUE), '-- first\n' + original, 'and leaves the file as it was');
		files.failing = false;
		await f.press('ControlLeft', 'KeyS');
		await f.until(() => !model.dirty, 'a later Save writes it');
		assert.equal(file(f, VALUE), '-- first\n-- second\n' + original);

		files.held = Promise.withResolvers<void>();
		await type(f, '-- third\n');
		await f.press('ControlLeft', 'KeyS');
		await files.arrived.promise;
		await type(f, '-- fourth\n');
		const held = files.held; files.held = undefined; held.resolve();
		await f.until(() => file(f, VALUE).includes('-- third\n'), 'the held write lands');
		for (let index = 0; index < 4; index++) await f.frame();
		assert.equal(file(f, VALUE), '-- first\n-- second\n-- third\n' + original, 'the write holds the text of the moment Save was pressed');
		assert.equal(model.dirty, true, 'text typed during the write is still unsaved');
		assert.equal(model.buffer.getText(), '-- first\n-- second\n-- third\n-- fourth\n' + original);
		await f.press('ControlLeft', 'KeyS');
		await f.until(() => !model.dirty, 'the last Save finishes');
	});

	await t.test('Undo and Redo walk back and forward through typed text, across a Save', async () => {
		const model = await open(f, 'value.lua'), original = model.buffer.getText();
		await type(f, '-- one\n');
		await f.press('ControlLeft', 'KeyS');
		await f.until(() => !model.dirty, 'Save finishes');
		await type(f, '-- two\n');

		await f.press('ControlLeft', 'KeyZ');
		assert.equal(model.buffer.getText(), '-- one\n' + original); assert.equal(model.dirty, false, 'back at the saved text');
		await f.press('ControlLeft', 'KeyZ');
		assert.equal(model.buffer.getText(), original); assert.equal(model.dirty, true, 'before the saved text is unsaved again');
		await f.press('ControlLeft', 'KeyY'); await f.press('ControlLeft', 'KeyY');
		assert.equal(model.buffer.getText(), '-- one\n-- two\n' + original);
		assert.equal(file(f, VALUE), '-- one\n' + original, 'Undo and Redo never write');
		await f.press('ControlLeft', 'KeyS');
		await f.until(() => !model.dirty, 'the last Save finishes');
	});

	await t.test('closing an unsaved document asks: Cancel keeps it, Discard reverts it, Save writes it', async () => {
		let model = await open(f, 'value.lua');
		const original = file(f, VALUE);
		await type(f, '-- kept\n');

		await f.press('ControlLeft', 'KeyW'); await f.press('Escape');
		assert.equal(isOpen(f, VALUE), true, `Cancel leaves the document open: ${tabs(f).join(', ')}`);
		assert.equal(model.buffer.getText(), '-- kept\n' + original); assert.equal(model.dirty, true);

		await f.press('ControlLeft', 'KeyW'); await f.press('Tab'); await f.press('Enter');
		await f.until(() => !isOpen(f, VALUE), 'Discard closes the document');
		assert.equal(file(f, VALUE), original, 'Discard does not write');
		model = await open(f, 'value.lua');
		assert.equal(model.buffer.getText(), original, 'the discarded text is gone'); assert.equal(model.dirty, false);

		await type(f, '-- saved on close\n');
		await f.press('ControlLeft', 'KeyW'); await f.press('Enter');
		await f.until(() => !isOpen(f, VALUE), 'Save closes the document');
		assert.equal(file(f, VALUE), '-- saved on close\n' + original);
	});

	await t.test('Save All writes every unsaved document', async () => {
		const value = await open(f, 'value.lua'), valueSource = file(f, VALUE);
		await type(f, '-- value\n');
		const entry = await open(f, 'entry.lua'), entrySource = file(f, ENTRY);
		await type(f, '-- entry\n');
		await f.runPaletteCommand('File: Save All');
		await f.until(() => !value.dirty && !entry.dirty, 'Save All finishes');
		assert.equal(file(f, VALUE), '-- value\n' + valueSource);
		assert.equal(file(f, ENTRY), '-- entry\n' + entrySource);
	});
});

test('unsaved text survives closing the Studio and starting it again', async t => {
	const first = await startStudio(t, { cart: 'edit_restart_test' });
	await booted(first);
	await open(first, 'value.lua');
	const original = file(first, VALUE);
	await type(first, '-- not saved yet\n');
	await first.close();
	assert.equal(file(first, VALUE), original, 'closing the Studio does not write an unsaved document');

	const f = await startStudio(t, { cart: 'edit_restart_test', files: first.files, storage: first.storage });
	await booted(f);
	const model = await open(f, 'value.lua');
	assert.equal(model.buffer.getText(), '-- not saved yet\n' + original, 'the unsaved text is back');
	assert.equal(model.dirty, true, 'and still marked unsaved');
	await f.press('ControlLeft', 'KeyS');
	await f.until(() => !model.dirty, 'Save finishes');
	assert.equal(file(f, VALUE), '-- not saved yet\n' + original);
});
