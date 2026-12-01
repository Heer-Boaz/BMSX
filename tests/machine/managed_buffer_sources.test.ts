import assert from 'node:assert/strict';
import test from 'node:test';
import { RecordTypeKind as K, type ProgramRecordType } from '../../toolchain/ts/lua/compiler/record_types';
import { buildLuaSemanticWorkspaceSnapshot } from '../../toolchain/ts/lua/semantic/model';
import { RecordTypes } from '../../toolchain/ts/lua/static/record_types';
import { createPathModuleBindingsFixture } from '../helpers/lua_semantic_project';

function validate(source: string, imports: readonly ProgramRecordType[] = []) {
	const sources = [{ path: 'main', source }];
	const records = new RecordTypes(buildLuaSemanticWorkspaceSnapshot(sources,
		createPathModuleBindingsFixture(['main'])), imports);
	records.validate();
	return records;
}

const invalid: readonly [string, string, RegExp][] = [
	['data replacement', 'local b=buffer<i32>{1} b.data=array<i32>{2}', /readonly/],
	['length assignment', 'local b=buffer<i32>{1} b.length=2', /readonly/],
	['named literal', 'local b=buffer<i32>{x=1}', /positional elements/],
	['wrong literal type', 'local b=buffer<i32>{1.0}', /Expected i32, received f32/],
	['array as buffer', 'local b:buffer<i32>=array<i32>{1}', /Expected buffer<i32>, received array<i32>/],
	['resize array', 'buffer.resize(array<i32>{1}, 2)', /requires a nonnullable buffer/],
	['resize nullable', 'local b:buffer<i32>?=nil buffer.resize(b,2)', /requires a nonnullable buffer/],
	['missing resize length', 'buffer.resize(buffer<i32>{1})', /requires a buffer, a u32 length/],
	['extra resize argument', 'buffer.resize(buffer<i32>{1},2,0,9)', /requires a buffer, a u32 length/],
	['wrong resize fill', 'buffer.resize(buffer<i32>{1},2,1.0)', /Expected i32, received f32/],
	['table operation', 'return pairs(buffer<i32>{1})', /Table operations/],
	['raw store', 'mem32le[4]=buffer<i32>{1}', /unregistered raw memory/],
	['inferred length callback escape', 'local b=buffer<i32>{1} local f=function() return b.length end print(f)', /u32 parameter or result/],
];
for (const [name, source, diagnostic] of invalid)
	test(`managed buffer source rejects ${name}`, () => assert.throws(() => validate(source), diagnostic));

test('buffer layouts are canonical managed records over ordinary arrays', () => {
	const types = new Map(validate(`record row count:i32 end
struct branch children:buffer<branch>? count:i32 end
local scalar=buffer<i32>{1,2}
local unsigned=buffer<u32>{0,2147483648,4294967295}
local refs=buffer<row?>{nil,row{count=3}}
local recursive=buffer<branch>{branch{children=nil,count=5}}
local nested=buffer<buffer<i32>>{scalar}
local same:buffer<buffer<i32>>=unbox<buffer<buffer<i32>>>(box(nested))
return same.data[1].data[1]`).ownTypes().map(type => [type.name, type]));
	assert.deepEqual(types.get('buffer<i32>'), {
		name: 'buffer<i32>', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: false,
		fields: [{ name: 'data', offset: 0, type: { kind: K.Array, name: 'array<i32>' } },
			{ name: 'length', offset: 4, type: { kind: K.U32, name: '' } }], edges: [{ offset: 0, kind: 14 }],
	});
	assert.equal(types.get('array<main.branch>')!.stride, 8);
	assert.deepEqual(types.get('array<main.branch>')!.edges, [{ offset: 0, kind: 13 }]);
	assert.deepEqual(types.get('array<buffer<i32>>')!.edges, [{ offset: 0, kind: 13 }]);
	assert.deepEqual(types.get('array<u32>')!.edges, []);
});

test('buffer construction reuses imported builtin descriptors and their array closure', () => {
	const imports = validate('local b=buffer<i32>{1,2}').ownTypes();
	const records = validate('local b=buffer<i32>{3,5} return b.data[1]', imports);
	assert.deepEqual(records.ownTypes(), []);
	assert.deepEqual(records.importedTypes(), imports);
});

test('ordinary buffer identifiers and shadowed resize calls retain their meanings', () => {
	assert.doesNotThrow(() => validate(`local buffer={resize=function(a:i32,b:i32):i32 return a+b end}
return buffer.resize(3,5)`));
	assert.doesNotThrow(() => validate('local buffer,last=1,3 return buffer<last and buffer or last'));
});

test('builtin buffer use rejects an imported schema with a different extent or edge contract', () => {
	const types = validate('local b=buffer<i32>{1}').ownTypes();
	for (const replacement of [{ bodyBytes: 32 }, { edges: [] }, { stride: 4 }]) {
		const imports = types.map(type => type.name === 'buffer<i32>' ? { ...type, ...replacement } : type);
		assert.throws(() => validate('local b=buffer<i32>{2}', imports), /builtin buffer descriptor disagrees/);
	}
});
