import test from 'node:test';
import assert from 'node:assert/strict';
import { rowBounds, startStudio } from './helpers/studio_flow';

// Contract 12, Scene editor: it shows the members the source registers, and each edit
// rewrites only its own part of that source. The edited scene is the one the cart runs,
// so the saved result is read back from the living actors after a reboot.

const RUNNER = "\t\t{ member_id = 'runner', definition_id = 'studio_test.runner', options = { id = 'runner' }, x = 200, y = 24 },\n";
const BYSTANDER = "\t\t{ member_id = 'bystander', definition_id = 'studio_test.bystander', options = { id = 'bystander' }, x = 200, y = 168 },\n";

test('the Scene editor shows the members of the source and writes each edit back', async t => {
	const f = await startStudio(t);
	const { tool } = f;
	await f.waitForTestFrame();
	const group = () => f.ide.editor.editorParts.activeGroup.model;
	const type = async (typed: string) => { await f.clipboard.writeText(typed); await f.press('ControlLeft', 'KeyV'); };
	f.harness.openLuaSource('scenes/live.lua'); await f.frame();
	await f.clickTab(group().activeTab.id);
	const model = f.harness.getActiveEditorDocument().model, original = model.buffer.getText();
	assert.ok(original.includes(RUNNER + BYSTANDER), 'the scene registers the runner and then the bystander');
	/** The source with the member lines of the scene replaced. */
	const written = (...members: string[]) => original.replace(RUNNER + BYSTANDER, members.join(''));

	await f.runPaletteCommand('Scene Editor: Open'); await f.frame();
	await f.press('Enter');
	await f.until(() => group().activeTab.kind === 'scene_editor', 'the scene of the open source opens');
	const scene: any = f.ide.editor.mainWorkspace.primary;
	const outline = () => scene.hierarchy.control.view.outline;
	const members = () => outline().rows.filter((row: any) => row.element.kind === 'member').map((row: any) => row.element.entry.memberId.value);
	const select = (member: string) => f.click(rowBounds(outline(), outline().rows.findIndex((row: any) => row.element.entry?.memberId.value === member)));
	/** The position fields of the selected member as shown, by axis. */
	const position = () => Object.fromEntries(scene.details.control.view.properties.map((property: any) => [property.descriptor.axis, property.text]));

	await t.test('the hierarchy and the details show what the source says', async () => {
		assert.deepEqual(members(), ['runner', 'bystander']);
		await select('bystander');
		assert.deepEqual(position(), { x: '200', y: '168' });
		await select('runner');
		assert.deepEqual(position(), { x: '200', y: '24' });
	});

	const moved = RUNNER.replace('y = 24', 'y = 40');
	await t.test('a typed position replaces that number only, as one Undo step', async () => {
		const y = scene.details.control.view.properties.find((property: any) => property.descriptor.axis === 'y');
		await f.click(y.bounds); await f.press('ControlLeft', 'KeyA'); await type('40'); await f.press('Enter'); await f.frame();
		assert.equal(model.buffer.getText(), written(moved, BYSTANDER));
		model.undo(); await f.frame();
		assert.equal(model.buffer.getText(), original);
		assert.deepEqual(position(), { x: '200', y: '24' }, 'the editor follows the source back');
		model.redo(); await f.frame();
		assert.deepEqual(position(), { x: '200', y: '40' });
	});

	await t.test('Move Member Down swaps two whole members', async () => {
		await select('runner');
		await f.runPaletteCommand('Scene Editor: Move Member Down'); await f.frame();
		assert.equal(model.buffer.getText(), written(BYSTANDER, moved));
		assert.deepEqual(members(), ['bystander', 'runner']);
	});

	let added = '';
	await t.test('Add Member appends a member of the chosen prefab where the scene is clicked', async () => {
		await f.runPaletteCommand('Scene Editor: Add Member…'); await f.frame();
		await type('studio_test.bystander'); await f.press('Enter'); await f.frame();
		await f.click(scene.view.viewport.bounds); await f.frame();
		const text = model.buffer.getText(), start = text.indexOf(moved) + moved.length;
		added = text.slice(start, text.indexOf('\n', start) + 1);
		assert.match(added, /^\t\t\{ member_id = 'studio_test\.bystander', definition_id = 'studio_test\.bystander', x = -?\d+, y = -?\d+ \},\n$/);
		assert.equal(text, written(BYSTANDER, moved, added));
		assert.deepEqual(members(), ['bystander', 'runner', 'studio_test.bystander']);
	});

	const renamed = () => added.replace("member_id = 'studio_test.bystander'", "member_id = 'walker'");
	await t.test('Rename Member rewrites the member id', async () => {
		await select('studio_test.bystander');
		await f.runPaletteCommand('Scene Editor: Rename Member…'); await f.frame();
		await f.press('ControlLeft', 'KeyA'); await type('walker'); await f.press('Enter'); await f.frame();
		assert.equal(model.buffer.getText(), written(BYSTANDER, moved, renamed()));
	});

	const optioned = moved.replace("{ id = 'runner' }", "{ id = 'sprinter' }");
	await t.test('a typed option value replaces that value, quoted as the source needs', async () => {
		await select('runner');
		const [id] = scene.details.control.view.optionProperties;
		assert.deepEqual([id.descriptor.label, id.text], ['id', 'runner']);
		await f.click(id.bounds); await f.press('ControlLeft', 'KeyA'); await type('sprinter'); await f.press('Enter'); await f.frame();
		assert.equal(model.buffer.getText(), written(BYSTANDER, optioned, renamed()));
	});

	await t.test('Remove Member takes the whole member out', async () => {
		await select('bystander');
		await f.runPaletteCommand('Scene Editor: Remove Member'); await f.frame();
		assert.equal(model.buffer.getText(), written(optioned, renamed()));
		assert.deepEqual(members(), ['runner', 'walker']);
	});

	await t.test('the saved scene is the scene the rebooted cart runs', async () => {
		await f.runPaletteCommand('File: Save All');
		await f.until(() => !model.dirty, 'Save All finishes');
		await f.runPaletteCommand('Run: Reboot');
		await f.until(() => f.ide.boots.latestOperation?.result !== undefined, 'the reboot finishes');
		await f.waitForTestFrame();
		const { target } = await tool('studio_pause_runtime', { target: (await tool('studio_runtime_status')).target });
		const { actors } = await tool('studio_list_actors', { inspection: (await tool('studio_inspect_runtime', { target })).inspection, start: 0, count: 50 });
		assert.deepEqual(actors.slice(3).map((actor: any) => actor.definitionId.display), ['studio_test.runner', 'studio_test.bystander']);
		const runner = actors.find((actor: any) => actor.id.display === 'sprinter');
		const { nodes } = await tool('studio_read_actor_tree', { actor: runner.reference, start: 0, count: 50 });
		const details = await tool('studio_read_actor_node', { node: nodes.find((node: any) => node.kind === 'actor').reference });
		assert.equal(details.properties.find((property: any) => property.label === 'oy').value, '40', 'the runner has its new id and starts where the editor put it');
	});
});

test('the Scene editor draws the rectangles of a constructor and of a factory', async t => {
	const f = await startStudio(t);
	await f.waitForTestFrame();
	const group = () => f.ide.editor.editorParts.activeGroup.model;
	f.harness.openLuaSource('scenes/artwork.lua'); await f.frame();
	await f.clickTab(group().activeTab.id);
	await f.runPaletteCommand('Scene Editor: Open'); await f.frame();
	await f.clipboard.writeText('studio_test.artwork'); await f.press('ControlLeft', 'KeyV'); await f.press('Enter');
	await f.until(() => group().activeTab.kind === 'scene_editor', 'the artwork scene opens');
	const scene: any = f.ide.editor.mainWorkspace.primary;
	const rectangles = scene.view.authoring.visualScene.canvas.filter((visual: any) => visual.kind === 'rectangle')
		.map((visual: any) => [visual.entry.memberId.value, visual.width, visual.height, visual.color, visual.attachment.ox, visual.attachment.oy]);
	assert.deepEqual(rectangles, [
		['black_rectangle', 48, 32, 0xff000000, 0, 0],
		['white_rectangle', 48, 32, 0xffffffff, 0, 0],
		['bar', 72, 4, 0xff26a3bb, 3, 5],
	]);
});
