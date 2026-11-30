import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LuaSemanticWorkspace } from '../../toolchain/ts/lua/semantic/model';
import { StructTypes } from '../../toolchain/ts/lua/static/struct_types';
import { createPathModuleBindingsFixture } from '../helpers/lua_semantic_project';

const path = 'machine/bios/kernel/gc_root_banks.lua';
const source = readFileSync(path, 'utf8');

test('root bank and Thread root descriptors bind the exact raw publication layout', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture([path]));
	const file = workspace.updateFile(path, source);
	const span = file.chunk.body.get(file.chunk.body.length - 1).span;
	const types = new StructTypes(workspace.getSnapshot(), { value: () => undefined, storage: () => undefined });
	for (const [name, size, fields] of [
		['root_descriptors', 12, [['root', 0, 4], ['active', 4, 4], ['monitor', 8, 4]]],
	] as const) {
		const type = types.resolve(path, { name, arrayLengths: [], span });
		assert.equal(type.size, size, name);
		for (const [name, offset, size] of fields) {
			const field = type.struct!.fields.get(name);
			assert.ok(field, name);
			assert.equal(field.offset, offset, name);
			assert.equal(field.size, size, name);
		}
	}
});
