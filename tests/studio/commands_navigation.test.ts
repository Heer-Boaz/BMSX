import test from 'node:test';
import assert from 'node:assert/strict';
import { asInteger } from '../../machine/ts/machine/cpu/values/value';
import { codePositionBounds } from '../helpers/studio_driver';
import { startStudio } from '../helpers/studio_flow';

// Contract 15: commands and navigation, by their result. Every command is chosen in the
// command palette and answered with the keyboard, on a cart whose entry calls a global
// function that value.lua declares.

const VALUE = 'carts/edit_restart_test/value.lua', ENTRY = 'carts/edit_restart_test/entry.lua';
const DECLARATION = `function shared_probe(amount)
	return amount + 1
end

`;
const USES = '\tedit_restart_loop_probe = shared_probe(1) + shared_probe(2)\n';

test('commands and navigation', async t => {
	const f = await startStudio(t, { cart: 'edit_restart_test' });
	await f.until(() => f.tasks.ready && asInteger(f.guest.global('edit_restart_new_game_count')) === 1, 'the cart reaches its main loop');
	const group = () => f.ide.editor.editorParts.activeGroup.model;
	/** The open picker: the workbench has one, and so has each editor part. */
	const picker = () => f.ide.editor.quickInput.visible ? f.ide.editor.quickInput : f.ide.editor.editorParts.activePart.quickInput;
	const text = () => f.harness.getActiveEditorDocument().model.buffer.getText();
	/** Where the user is: the active tab, and the line and column of the caret, counted from one. */
	const place = () => { const { view } = f.harness.getActiveEditorDocument(); return [group().activeTab.title, view.cursorRow + 1, view.cursorColumn + 1]; };
	const open = async (path: string) => {
		f.harness.openLuaSource(path); await f.frame();
		await f.clickTab(group().activeTab.id);
		return f.harness.getActiveEditorDocument().model;
	};
	/** Click inside the first occurrence of a text in the active source. */
	const clickOn = async (target: string, inside = 1) => {
		const lines = text().split('\n'), row = lines.findIndex(line => line.includes(target));
		await f.click(codePositionBounds(f, row, lines[row].indexOf(target) + inside));
	};
	const type = async (typed: string) => { await f.clipboard.writeText(typed); await f.press('ControlLeft', 'KeyV'); };
	/** Move the picker's selection to the first row that matches, and accept it. */
	const choose = async (matches: (label: string, description: string) => boolean) => {
		const { list } = picker().model;
		const wanted = list.rows.findIndex(({ item }) => matches(item.label, item.description ?? ''));
		assert.ok(wanted >= 0, `the picker offers the row: ${list.rows.map(({ item }) => item.label).join(' / ')}`);
		while (list.selectionIndex !== wanted) await f.press(list.selectionIndex < wanted ? 'ArrowDown' : 'ArrowUp');
		await f.press('Enter'); await f.frame();
	};
	const lineOf = (source: string, target: string) => source.split('\n').findIndex(line => line.includes(target)) + 1;

	const value = await open('value.lua');
	value.pushEditOperations([{ offset: 0, deleteLength: 0, text: DECLARATION }]);
	const entry = await open('entry.lua'), init = 'local init<const> = function()\n';
	entry.pushEditOperations([{ offset: text().indexOf(init) + init.length, deleteLength: 0, text: USES }]);
	await f.runPaletteCommand('File: Save All');
	await f.until(() => !value.dirty && !entry.dirty, 'Save All finishes');
	const useLine = lineOf(text(), 'shared_probe(1)'), firstUse = USES.indexOf('shared_probe(1)') + 1, secondUse = USES.indexOf('shared_probe(2)') + 1;

	await t.test('Go to Definition opens the declaration in another file; Back and Forward return', async () => {
		await clickOn('shared_probe(1)', 3);
		const departure = place();
		assert.deepEqual(departure, ['entry.lua', useLine, firstUse + 3]);
		await f.runPaletteCommand('Go: Go to Definition'); await f.frame();
		assert.deepEqual(place(), ['value.lua', 1, 'function '.length + 1], 'the caret is on the declared name');
		await f.runPaletteCommand('Go: Back'); await f.frame();
		assert.deepEqual(place(), departure);
		await f.runPaletteCommand('Go: Forward'); await f.frame();
		assert.deepEqual(place(), ['value.lua', 1, 'function '.length + 1]);
	});

	await t.test('Go to File and Go to Symbol in Workspace open what was typed', async () => {
		await f.runPaletteCommand('Go: Go to File'); await f.frame();
		await type('entry.lua');
		await f.until(() => picker().model.list.rows.length > 0, 'the files are listed');
		await choose((label, description) => label === 'entry.lua' && description.includes('carts/edit_restart_test'));
		assert.equal(place()[0], 'entry.lua');
		await open('value.lua');
		await f.runPaletteCommand('Go: Go to Symbol in Workspace'); await f.frame();
		await type('new_game'); await f.press('Enter'); await f.frame();
		assert.deepEqual(place(), ['entry.lua', lineOf(entry.buffer.getText(), 'function new_game()'), 'function '.length + 1]);
	});

	await t.test('Go to References lists every use and opens the chosen one', async () => {
		await open('value.lua');
		await clickOn('function shared_probe', 12);
		await f.runPaletteCommand('Go: Go to References'); await f.frame();
		assert.deepEqual(picker().model.list.rows.map(({ item }) => [item.label, item.description]),
			[[USES.trim(), 'entry.lua'], [USES.trim(), 'entry.lua'], ['function shared_probe(amount)', 'value.lua']]);
		while (picker().model.list.selectionIndex !== 1) await f.press(picker().model.list.selectionIndex < 1 ? 'ArrowDown' : 'ArrowUp');
		await f.press('Enter'); await f.frame();
		assert.deepEqual(place(), ['entry.lua', useLine, secondUse], 'the second use');
	});

	await t.test('Show Call Hierarchy opens the function with its callers', async () => {
		await open('value.lua');
		await clickOn('function shared_probe', 12);
		await f.runPaletteCommand('Go: Show Call Hierarchy');
		await f.until(() => group().activeTab.kind === 'call_hierarchy', 'the hierarchy opens');
		const tab = group().activeTab;
		if (tab.kind !== 'call_hierarchy') throw new Error('call hierarchy required');
		await f.until(() => tab.tree.rows.length > 1, 'the callers are listed');
		assert.deepEqual(tab.tree.rows.map(row => [row.depth, row.element.node.name]), [[0, 'shared_probe'], [1, 'init']], 'the caller is in another file');
	});

	await t.test('Rename Symbol renames every use, also in a file that is not open', async () => {
		await open('entry.lua');
		await f.press('ControlLeft', 'KeyW');
		await open('value.lua');
		await clickOn('function shared_probe', 12);
		await f.runPaletteCommand('Edit: Rename Symbol'); await f.frame();
		await f.press('ControlLeft', 'KeyA'); await type('shared_total'); await f.press('Enter');
		await f.until(() => value.buffer.getText().startsWith('function shared_total(amount)'), 'the declaration is renamed');
		assert.equal(group().tabs.some(tab => tab.title === 'entry.lua'), false, 'the other file stays closed');
		assert.ok(f.files.records.get(ENTRY)!.contents.includes(USES), 'a rename does not save');
		await f.runPaletteCommand('File: Save All');
		await f.until(() => !value.dirty && f.files.records.get(ENTRY)!.contents.includes('shared_total(1) + shared_total(2)'), 'Save All writes both files');
		assert.equal(f.files.records.get(VALUE)!.contents.includes('shared_probe'), false);
		assert.equal(f.files.records.get(ENTRY)!.contents.includes('shared_probe'), false);
	});

	await t.test('Find in Workspace finds saved and unsaved text, and opens the chosen match', async () => {
		await open('value.lua');
		value.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- unsaved shared_total note\n' }]);
		await f.runPaletteCommand('Search: Find in Workspace'); await f.frame();
		await type('shared_total'); await f.press('Enter');
		const tab = group().activeTab;
		if (tab.kind !== 'workspace_search') throw new Error('workspace search required');
		await f.until(() => tab.tree.rows.length === 6, 'the search finishes');
		assert.deepEqual(tab.tree.rows.map(({ element }) => [element.file.resource.path, element.match === undefined ? 'file' : `${element.match.row + 1}:${element.match.start + 1}`]), [
			['entry.lua', 'file'], ['entry.lua', `${useLine}:${USES.indexOf('shared_probe(1)') + 1}`], ['entry.lua', `${useLine}:${USES.indexOf('shared_probe(2)') + 1}`],
			['value.lua', 'file'], ['value.lua', '1:12'], ['value.lua', '2:10'],
		], 'matches by file, the unsaved line included');
		await f.press('Tab');
		while (tab.tree.selectionIndex !== 2) await f.press('ArrowDown');
		await f.press('Enter'); await f.frame();
		assert.deepEqual(place(), ['entry.lua', useLine, secondUse]);
		await open('value.lua'); await f.press('ControlLeft', 'KeyZ');
	});

	await t.test('Format Document indents the source in one undoable step and leaves strings and comments', async () => {
		await open('value.lua');
		const before = text(), messy = "if shared_total then\nlocal note = '  two  spaces  '   -- keep   this\n\t\t\treturn\nend\n";
		await f.press('ControlLeft', 'Home'); await type(messy);
		await f.runPaletteCommand('Edit: Format Document'); await f.frame();
		assert.equal(text(), "if shared_total then\n\tlocal note = '  two  spaces  '   -- keep   this\n\treturn\nend\n" + before);
		await f.press('ControlLeft', 'KeyZ');
		assert.equal(text(), messy + before, 'one Undo takes the formatting back');
		await f.press('ControlLeft', 'KeyZ');
		assert.equal(text(), before);
	});

	await t.test('New Lua File creates the file in the workspace and opens it', async () => {
		await f.runPaletteCommand('File: New Lua File'); await f.frame();
		await type('extra/made.lua'); await f.press('Enter');
		await f.until(() => group().activeTab.title === 'made.lua', 'the new file opens');
		assert.equal(f.files.records.has('carts/edit_restart_test/extra/made.lua'), true);
		// A new source starts as one empty line.
		await type('return 1\n'); await f.press('ControlLeft', 'KeyS');
		await f.until(() => f.files.records.get('carts/edit_restart_test/extra/made.lua')!.contents === 'return 1\n\n', 'the new file saves');
	});
});
