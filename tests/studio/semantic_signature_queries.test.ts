import { createPathModuleProjectFixture } from '../helpers/lua_semantic_project';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildLuaSemanticFrontend } from '../../toolchain/ts/lua/semantic/frontend';

test('hover presents the written header at a short call and at its definition', () => {
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'header.lua', source: 'local function run(first, second) return first + second end\nrun(1)' }]));
	assert.deepEqual(frontend.provideHover('header.lua', 2, 2)!.contents, [{ label: '(function) run(first, second)' }]);
	assert.deepEqual(frontend.provideHover('header.lua', 1, 17)!.contents, [{ label: '(function) run(first, second)' }]);
});

test('distinct written functions assigned to one binding retain distinct signatures', () => {
	const frontend = buildLuaSemanticFrontend(...createPathModuleProjectFixture([{ path: 'multiple.lua', source: [
		'local callback',
		'callback = function(first) return first + 1 end',
		'callback = function(second, third) return second + third end',
		'callback(1)',
	].join('\n') }]));
	const signature = frontend.provideSignatureHelp('multiple.lua', 4, 10)!;
	assert.deepEqual(signature.signatures.map(item => item.label), ['callback(first)', 'callback(second, third)']);
	assert.equal(signature.activeSignature, 0);
});
