import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { rowBounds, startStudio } from '../helpers/studio_flow';

// Contract 12, Animation and Audio Event Map editors: each shows what its source says
// and rewrites only the part an edit names.

test('the Animation and Audio Event Map editors show their source and write each edit back', async t => {
	const f = await startStudio(t);
	await f.waitForTestFrame();
	const group = () => f.ide.editor.editorParts.activeGroup.model;
	const picker = () => f.ide.editor.quickInput.visible ? f.ide.editor.quickInput : f.ide.editor.editorParts.activePart.quickInput;
	const type = async (typed: string) => { await f.clipboard.writeText(typed); await f.press('ControlLeft', 'KeyV'); };
	/** Replace the text of the open input field and accept it. */
	const answer = async (typed: string) => { await f.press('ControlLeft', 'KeyA'); await type(typed); await f.press('Enter'); await f.frame(); };
	f.harness.openLuaSource('scenes/animated.lua'); await f.frame();
	await f.clickTab(group().activeTab.id);

	await t.test('Animation: Add Frame, Move Earlier and Remove Selection rewrite the frame list', async () => {
		const model = f.harness.getActiveEditorDocument().model, original = model.buffer.getText();
		const LIST = /(idle = \{ frames = \{)([^}]*)(\})/;
		/** The frames of the sequence as written, and the source around that list. */
		const frames = () => [...model.buffer.getText().match(LIST)![2].matchAll(/'([^']+)'/g)].map(match => match[1]);
		const around = () => model.buffer.getText().replace(LIST, '$1$3');
		await f.runPaletteCommand('Animation: Open'); await f.frame();
		await type('idle'); await f.press('Enter');
		await f.until(() => group().activeTab.kind === 'animation', 'the sequence opens');
		const animation: any = group().activeTab;
		assert.deepEqual([animation.title, animation.keys.unit, animation.keys.extentMaximum], ['ANIM idle', 'frame', 2], 'two frames, as the source says');

		await f.runPaletteCommand('Animation: Add Frame'); await f.frame();
		await type('tiny_3b_font_code_0x42'); await f.press('Enter'); await f.frame();
		assert.deepEqual(frames(), ['studio_test_marker', 'tiny_3b_font_code_0x41', 'tiny_3b_font_code_0x42']);
		assert.equal(animation.keys.extentMaximum, 3, 'the editor follows the source');
		await f.runPaletteCommand('Animation: Move Earlier in Authored Order'); await f.frame();
		assert.deepEqual(frames(), ['studio_test_marker', 'tiny_3b_font_code_0x42', 'tiny_3b_font_code_0x41'], 'the added frame is the selected one');
		await f.runPaletteCommand('Animation: Remove Selection'); await f.frame();
		assert.deepEqual(frames(), ['studio_test_marker', 'tiny_3b_font_code_0x41']);
		assert.equal(around(), original.replace(LIST, '$1$3'), 'nothing outside the frame list changed');
	});

	await t.test('Audio Events: a new map is a file; Add, Edit and Remove Property rewrite one key', async () => {
		const PATH = 'carts/studio_test/res/data/events.aem.yaml';
		await f.runPaletteCommand('Audio Events: New Audio Event Map'); await f.frame();
		await f.press('Enter');
		await f.until(() => group().activeTab.kind === 'aem_editor', 'the new map opens');
		const map: any = group().activeTab, text = () => map.workingCopy.buffer.getText();
		const rows = () => map.tree.rows.map((row: any) => [row.depth, row.element.label, row.element.value]);
		assert.equal(f.files.records.get(PATH)!.contents, 'events: {}\n', 'the file exists as soon as the map does');
		assert.deepEqual(rows(), [[0, 'Map', ''], [1, 'events', '{}']]);

		await f.click(rowBounds(map.tree, 0));
		await f.runPaletteCommand('Audio Events: Add Event, Rule or Property'); await f.frame();
		await type('Custom property'); await f.press('Enter'); await f.frame();
		await answer('note');
		await answer('first draft');
		await f.until(() => text() !== 'events: {}\n', 'the property is written');
		assert.deepEqual(parse(text()), { events: {}, note: 'first draft' });
		assert.deepEqual(rows()[2], [1, 'note', 'first draft']);

		await f.click(rowBounds(map.tree, 2));
		await f.runPaletteCommand('Audio Events: Edit Property'); await f.frame();
		await answer('second draft');
		await f.until(() => text().includes('second'), 'the value is rewritten');
		assert.deepEqual(parse(text()), { events: {}, note: 'second draft' });

		await f.click(rowBounds(map.tree, 2));
		await f.runPaletteCommand('Audio Events: Remove Event, Rule or Property'); await f.frame();
		assert.equal(text(), 'events: {}\n', 'removing the property gives the first source back');
		assert.equal(f.files.records.get(PATH)!.contents, 'events: {}\n', 'none of it was saved');
	});
});
