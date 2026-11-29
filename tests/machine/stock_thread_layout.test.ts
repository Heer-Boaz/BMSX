import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { StockThreadField } from '../../toolchain/ts/firmware/stock_thread';
import { LuaSemanticWorkspace } from '../../toolchain/ts/lua/semantic/model';
import { StructTypes } from '../../toolchain/ts/lua/static/struct_types';
import { createPathModuleBindingsFixture } from '../helpers/lua_semantic_project';

test('stopped-machine inspection reads the fields of the installed BIOS thread layout', () => {
	const module = 'machine/bios/kernel/thread_create.lua';
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture([module]));
	const parsed = workspace.updateFile(module, readFileSync(module, 'utf8'));
	const span = parsed.chunk.body.get(parsed.chunk.body.length - 1).span;
	const types = new StructTypes(workspace.getSnapshot(), { value: () => undefined, storage: () => undefined });
	const layout = types.resolve(module, { name: 'new_thread_record', arrayLengths: [], span });
	for (const [name, offset] of [
		['header', StockThreadField.Header], ['status', StockThreadField.Status], ['resumer', StockThreadField.Resumer],
		['entry', StockThreadField.Entry], ['stack_block', StockThreadField.Backing], ['stack_capacity', StockThreadField.Capacity],
		['error_word', StockThreadField.ErrorWord], ['error_kind', StockThreadField.ErrorKind],
		['saved_basis', StockThreadField.Basis], ['saved_domain', StockThreadField.Domain], ['saved_pc', StockThreadField.Pc],
	] as const) assert.equal(layout.struct!.fields.get(name)!.offset, offset, name);
});
