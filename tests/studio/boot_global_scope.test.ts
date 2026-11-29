import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPathModuleBindingsFixture } from '../helpers/lua_semantic_project';
import { LuaSemanticWorkspace } from '../../toolchain/ts/lua/semantic/model';
import { createEditorSemanticFrontend } from '../../ide/editor/contrib/intellisense/frontend';

test('semantic frontend caching keeps the domain policy outside immutable syntax snapshots', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['capture.lua']));
	workspace.updateFile('capture.lua', 'return __bmsx_next');
	const snapshot = workspace.getSnapshot();
	const bios = createEditorSemanticFrontend(snapshot, 'system');
	const cart0 = createEditorSemanticFrontend(snapshot, 'cart');
	const cart1 = createEditorSemanticFrontend(snapshot, 'cart');
	assert.equal(bios.getFile('capture.lua').diagnostics.length, 1);
	assert.equal(cart0.getFile('capture.lua').diagnostics.length, 1);
	assert.equal(cart1.getFile('capture.lua').diagnostics.length, 1);
	for (let read = 0; read < 100; read++) {
		assert.equal(createEditorSemanticFrontend(snapshot, 'system'), bios);
		assert.equal(createEditorSemanticFrontend(snapshot, 'cart'), cart0);
		assert.equal(createEditorSemanticFrontend(snapshot, 'cart'), cart1);
	}
});
