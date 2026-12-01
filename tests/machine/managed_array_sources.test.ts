import assert from 'node:assert/strict';
import test from 'node:test';
import { RecordTypeKind as K, RECORD_NULLABLE, type ProgramRecordType } from '../../toolchain/ts/lua/compiler/record_types';
import { buildLuaSemanticWorkspaceSnapshot } from '../../toolchain/ts/lua/semantic/model';
import { RecordTypes } from '../../toolchain/ts/lua/static/record_types';
import { createPathModuleBindingsFixture } from '../helpers/lua_semantic_project';

type SourceModule = { path: string; source: string };
function validate(source: string, modules: SourceModule[] = [], imports: readonly ProgramRecordType[] = []) {
	const sources = [...modules, { path: 'main', source }];
	const records = new RecordTypes(buildLuaSemanticWorkspaceSnapshot(sources,
		createPathModuleBindingsFixture(sources.map(module => module.path))), imports);
	records.validate();
	return records;
}

const invalid: readonly [string, string, RegExp][] = [
	['wrong scalar literal', 'local a = array<i32>{1, 2.0}', /Expected i32, received f32/],
	['named literal element', 'local a = array<i32>{x=1}', /positional elements/],
	['keyed literal element', 'local a = array<i32>{[1]=1}', /positional elements/],
	['missing nonnullable initializer', 'record row x:i32 end local a = array<row>(2)', /explicit initializer/],
	['missing value initializer', 'local a = array<value>(2)', /explicit initializer/],
	['wrong fill', 'local a = array<bool>(2, 1)', /Expected bool, received i32/],
	['noninteger length', 'local a = array<i32>(2.0)', /Expected i32, received f32/],
	['missing length', 'local a = array<i32>()', /requires a length/],
	['too many arguments', 'local a = array<i32>(2, 0, 3)', /requires a length/],
	['fractional index', 'local a = array<i32>(2) return a[1.5]', /Expected i32, received f32/],
	['dynamic index', 'local a = array<i32>(2) local t = {} return a[t.n]', /Expected i32, received value/],
	['wrong assignment', 'local a = array<i32>(2) a[1] = 2.0', /Expected i32, received f32/],
	['wrong compound result', 'local a = array<i32>(2) a[1] /= 2', /Expected i32, received f32/],
	['readonly length', 'local a = array<i32>(2) a.length = 5', /readonly/],
	['unknown property', 'local a = array<i32>(2) return a.capacity', /readonly length/],
	['nullable access', 'local a:array<i32>? = nil return a[1]', /nullable reference/],
	['nullable length', 'local a:array<i32>? = nil return #a', /nullable reference/],
	['wrong element nullability', 'record row x:i32 end local a:array<row> = array<row?>(2)', /Expected array<main.row>, received array<main.row\?>/],
	['wrong nominal element', 'record a x:i32 end record b x:i32 end local v:array<a?> = array<b?>(2)', /Expected array<main.a\?>, received array<main.b\?>/],
	['table assignment', 'local a:array<i32> = {1,2}', /Expected array<i32>, received table/],
	['implicit boxing', 'local a:value = array<i32>(2)', /Expected value, received array<i32>/],
	['raw reference store', 'local a = array<i32>(2) mem32le[16] = a', /unregistered raw memory/],
	['array enumeration', 'local a = array<i32>(2) return pairs(a)', /Table operations/],
	['array metatable', 'local a = array<i32>(2) setmetatable(a,{})', /Table operations/],
	['table insert', 'local a = array<i32>(2) table.insert(a,3)', /Table operations/],
	['standalone inline element', 'struct point x:i32 end local a = array<point>(2) local p = a[1] return p', /no standalone value/],
	['unsigned remains inactive', 'local a = array<u32>(2)', /Unknown or inactive managed type/],
];
for (const [name, source, diagnostic] of invalid)
	test(`managed array source rejects ${name}`, () => assert.throws(() => validate(source), diagnostic));

test('managed array layouts contain one element contract and canonical nested types', () => {
	const types = new Map(validate(`
record row x:i32 end
struct slot index:i32 child:row? dynamic:value end
struct empty end
record owner rows:array<row?> nested:array<array<i32>?> end
local scalar = array<i32>{1,2,3}
local nullable = array<row?>(7)
local nested:array<array<i32>?> = array<array<i32>?>(2)
local slots = array<slot>{slot{index=1, child=nil, dynamic=box(nil)}}
local zeros = array<empty>(9)
slots[1] = slots[1]
slots[1].child = row{x=3}
return scalar[1] + #scalar + scalar.length + slots[1].index + #nested + #zeros
`).ownTypes().map(type => [type.name, type]));
	assert.equal(types.get('array<i32>')!.stride, 4);
	assert.deepEqual(types.get('array<i32>')!.edges, []);
	assert.deepEqual(types.get('array<main.row?>')!.elementType, {kind: (K.Record | RECORD_NULLABLE) >>> 0, name:'main.row'});
	assert.deepEqual(types.get('array<main.row?>')!.edges, [{offset:0,kind:13}]);
	assert.deepEqual(types.get('array<array<i32>?>')!.edges, [{offset:0,kind:14}]);
	assert.deepEqual(types.get('array<main.slot>')!.edges, [{offset:4,kind:13},{offset:8,kind:255}]);
	assert.equal(types.get('array<main.slot>')!.stride, 16);
	assert.equal(types.get('array<main.empty>')!.stride, 0);
	for (const type of types.values()) if (type.descriptorKind === 2) {
		assert.equal(type.bodyBytes, 16);
		assert.deepEqual(type.fields, []);
	}
});

test('managed array source preserves nested generic closes, tuple contracts and cross-module identity', () => {
	const records = validate(`import type {row} from 'model'
local model = require('model')
local rows:array<row?> = model.make(3)
local call = function(a:array<row?>):array<row?> return a end
local nested = array<array<array<row?>>> { array<array<row?>> { call(rows) } }
local exact:array<array<array<row?>>>=unbox<array<array<array<row?>>>>(box(nested))
return #exact`, [{path:'model',source:`export record row x:i32 end
local model = {}
function model.make(length:i32):array<row?> return array<row?>(length) end
return model`}]);
	assert.equal(records.ownTypes().filter(type => type.name === 'array<model.row?>').length, 1);
});

test('array constructor uses imported canonical descriptor and its element closure', () => {
	const scalar: ProgramRecordType = { name:'array<i32>', descriptorKind:2, elementType:{kind:K.I32,name:''},
		bodyBytes:16, alignment:4, stride:4, fields:[], edges:[], exported:false };
	const records = validate('local a = array<i32>(3) return #a', [], [scalar]);
	assert.deepEqual(records.ownTypes(), []);
	assert.deepEqual(records.importedTypes(), [scalar]);
});


test('legacy array identifiers preserve ordinary comparison parsing', () => {
	const records = validate('local array, last = 1, 3 local array_end = array < last and array or last return array_end');
	assert.deepEqual(records.ownTypes(), []);
});

test('local table and enumeration names preserve ordinary typed callable shadowing', () => {
	assert.doesNotThrow(() => validate(`local table = {read = function(a:array<i32>):i32 return a[1] end}
local pairs = function(a:array<i32>):i32 return #a end
local values = array<i32>{3}
return table.read(values), pairs(values)`));
});

test('managed array references terminate otherwise recursive inline element layouts', () => {
	const types = new Map(validate(`struct branch children:array<branch> value:i32 end
record tree root:branch end
local leaves = array<branch>{}
local root = tree{root=branch{children=leaves,value=1}}
return #root.root.children`).ownTypes().map(type => [type.name,type]));
	assert.equal(types.get('main.branch')!.bodyBytes,8);
	assert.equal(types.get('array<main.branch>')!.stride,8);
	assert.deepEqual(types.get('array<main.branch>')!.edges,[{offset:0,kind:14}]);
	assert.deepEqual(types.get('main.branch')!.fields[0].type,{kind:K.Array,name:'array<main.branch>'});
	assert.throws(() => validate('struct bad next:bad end local invalid=array<bad>{}'), /Recursive inline layout/);
});
