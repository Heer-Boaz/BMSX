import test from 'node:test';
import assert from 'node:assert/strict';
import { asInteger } from 'bmsx-machine/machine/cpu/values/value';
import { startStudio } from './helpers/studio_flow';

test('the quick menu belongs to whoever plays the game', async t => {
	const f = await startStudio(t, { cart: 'edit_restart_test' });
	await f.until(() => f.tasks.ready && asInteger(f.guest.global('edit_restart_new_game_count')) === 1, 'the cart reaches its main loop');
	/** The open menu holds the game. */
	const running = async () => {
		const start = f.cycles();
		for (let index = 0; index < 5; index += 1) await f.frame();
		return f.cycles() !== start;
	};
	const { editor } = f.ide;

	for (const keys of [['F10'], ['ControlRight', 'AltRight']]) {
		await f.press(...keys);
		assert.equal(await running(), false, `${keys.join('+')} opens the menu over the game`);
		await f.press(...keys);
		assert.equal(await running(), true, `${keys.join('+')} closes it`);
	}

	for (const keys of [['F10'], ['ControlRight', 'AltRight']]) {
		f.harness.openLuaSource('entry.lua'); await f.frame();
		await f.press(...keys);
		assert.equal(editor.menubar.expanded, keys[0] === 'F10', 'in the source editor F10 is the menu bar of Studio');
		if (editor.menubar.expanded) await f.press('Escape');
		await f.press('ControlRight', 'ShiftRight');
		assert.equal(editor.isActive, false);
		assert.equal(await running(), true, `${keys.join('+')} in the source editor opened no menu that still holds the game`);
	}
});
