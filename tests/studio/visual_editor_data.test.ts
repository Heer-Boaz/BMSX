import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { formatAemYamlDocument } from '../../ide/language/aem/yaml_formatter';
import { rowBounds, startStudio } from '../helpers/studio_flow';

test('Audio Events: a new map is a file; Add, Edit and Remove Property rewrite one key', async t => {
	const f = await startStudio(t);
	await f.waitForTestFrame();
	const group = () => f.ide.editor.editorParts.activeGroup.model;
	f.harness.openLuaSource('cart.lua'); await f.frame();
	await f.clickTab(group().activeTab.id);
	const type = async (typed: string) => { await f.clipboard.writeText(typed); await f.press('ControlLeft', 'KeyV'); };
	/** Replace the text of the open input field and accept it. */
	const answer = async (typed: string) => { await f.press('ControlLeft', 'KeyA'); await type(typed); await f.press('Enter'); await f.frame(); };

	const PATH = 'carts/studio_test/res/data/events.aem.yaml';
	await f.runPaletteCommand('Audio Events: New Audio Event Map'); await f.frame();
	await f.press('Enter');
	await f.until(() => group().activeTab.kind === 'aem_editor', 'the new map opens');
	const map: any = group().activeTab, text = () => map.workingCopy.buffer.getText();
	const rows = () => map.tree.rows.map((row: any) => [row.depth, row.element.label, row.element.value]);
	assert.equal(f.files.records.get(PATH)!.contents, 'channels: {}\nevents: {}\n', 'the file exists as soon as the map does');
	assert.deepEqual(rows(), [[0, 'Map', ''], [1, 'channels', '{}'], [1, 'events', '{}']]);

	await f.click(rowBounds(map.tree, 0));
	await f.runPaletteCommand('Audio Events: Add Event, Rule or Property'); await f.frame();
	await type('Custom property'); await f.press('Enter'); await f.frame();
	await answer('note');
	await answer('first draft');
	await f.until(() => text() !== 'channels: {}\nevents: {}\n', 'the property is written');
	assert.deepEqual(parse(text()), { channels: {}, events: {}, note: 'first draft' });
	assert.deepEqual(rows()[3], [1, 'note', 'first draft']);

	await f.click(rowBounds(map.tree, 3));
	await f.runPaletteCommand('Audio Events: Edit Property'); await f.frame();
	await answer('second draft');
	await f.until(() => text().includes('second'), 'the value is rewritten');
	assert.deepEqual(parse(text()), { channels: {}, events: {}, note: 'second draft' });

	await f.click(rowBounds(map.tree, 3));
	await f.runPaletteCommand('Audio Events: Remove Event, Rule or Property'); await f.frame();
	assert.equal(text(), 'channels: {}\nevents: {}\n', 'removing the property gives the first source back');
	assert.equal(f.files.records.get(PATH)!.contents, 'channels: {}\nevents: {}\n', 'none of it was saved');
	await f.click(rowBounds(map.tree, 1));
	await f.runPaletteCommand('Audio Events: Add Event, Rule or Property'); await f.frame();
	await answer('commentary');
	await f.until(() => text().includes('max_playbacks'), 'the channel has an explicit playback limit');
	assert.deepEqual(parse(text()), { channels: { commentary: { max_playbacks: 1 } }, events: {} });
});

test('Audio Events: formatting preserves player-defined channels and transport targets', () => {
	const source = `channels:
  commentary:
    max_playbacks: 1
    gain: 2048
events:
  timeout:
    channel: commentary
    rules:
      - go:
          pause:
            channel: commentary
  start:
    channel: commentary
    rules:
      - go:
          resume:
            channel: commentary`;
	assert.deepEqual(parse(formatAemYamlDocument(source, source.split('\n'))), parse(source));
});
