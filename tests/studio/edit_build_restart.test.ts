import test from 'node:test';
import assert from 'node:assert/strict';
import { asInteger } from '../../machine/ts/machine/cpu/values/value';
import { startStudio, type StudioFlow } from '../helpers/studio_flow';

// Contract 13: edit, build, restart. The cart's init stores value.lua's get() in
// edit_restart_module_probe; new_game runs once; then its main loop runs forever.

const cartGlobal = (f: StudioFlow, name: string) => asInteger(f.guest.global(name));

async function booted(f: StudioFlow) {
	await f.until(() => f.tasks.ready && cartGlobal(f, 'edit_restart_new_game_count') === 1, 'the cart reaches its main loop');
}

async function edit(f: StudioFlow, path: string, find: string, replacement: string) {
	f.harness.openLuaSource(path); await f.frame();
	const model = f.harness.getActiveEditorDocument().model, offset = model.buffer.getText().indexOf(find);
	assert.notEqual(offset, -1, `${path} contains its edit point`);
	model.pushEditOperations([{ offset, deleteLength: find.length, text: replacement }]);
	return model;
}

async function save(f: StudioFlow, model: Awaited<ReturnType<typeof edit>>, path: string) {
	await f.press('ControlLeft', 'KeyS');
	await f.until(() => !model.dirty, `Save writes ${path}`);
	assert.equal(f.files.records.get(`carts/edit_restart_test/${path}`)!.contents, model.buffer.getText(), 'the file holds the edited source');
}

test('an edit that is saved runs after Reboot, and not before', async t => {
	const f = await startStudio(t, { cart: 'edit_restart_test' });
	await booted(f);
	const model = await edit(f, 'value.lua', 'return 0', 'return 7');
	await save(f, model, 'value.lua');
	for (let index = 0; index < 3; index++) await f.frame();
	assert.equal(cartGlobal(f, 'edit_restart_module_probe'), 0, 'saving does not change the running cart');

	await f.runPaletteCommand('Run: Reboot');
	await f.until(() => f.ide.boots.latestOperation?.result !== undefined && cartGlobal(f, 'edit_restart_new_game_count') === 1, 'Reboot finishes and the cart starts again');
	assert.equal(cartGlobal(f, 'edit_restart_module_probe'), 7, 'the restarted cart runs the edited module');
});
