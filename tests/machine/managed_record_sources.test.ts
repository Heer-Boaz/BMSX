import assert from 'node:assert/strict';
import test from 'node:test';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { RecordTypeKind as K, RECORD_NULLABLE, type ProgramRecordType } from '../../toolchain/ts/lua/compiler/record_types';
import type { OptimizationLevel } from '../../toolchain/ts/lua/compiler/optimizer';
import { buildLuaSemanticWorkspaceSnapshot } from '../../toolchain/ts/lua/semantic/model';
import { RecordTypes } from '../../toolchain/ts/lua/static/record_types';
import { createPathModuleBindingsFixture } from '../helpers/lua_semantic_project';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';

type SourceModule = { path: string; source: string };

function compile(source: string, optLevel: OptimizationLevel = 3, modules: readonly SourceModule[] = []) {
	return compileLuaChunkToProgram(parseLuaChunk(source, 'main').chunk,
		modules.map(module => ({ ...module, chunk: parseLuaChunk(module.source, module.path).chunk })),
		{ entrySource: source, programDomain: 'system', optLevel });
}

function validateTypes(source: string, modules: readonly SourceModule[] = [], imports: readonly ProgramRecordType[] = []) {
	const sources = [...modules, { path: 'main', source }];
	const records = new RecordTypes(buildLuaSemanticWorkspaceSnapshot(sources,
		createPathModuleBindingsFixture(sources.map(module => module.path))), imports);
	records.validate();
	return records;
}

const invalid: readonly [name: string, source: string, diagnostic: RegExp][] = [
	['unknown field initializer', 'record row x: i32 end\nreturn row { missing = 1 }', /Unknown or duplicate record field 'missing'/],
	['duplicate field initializer', 'record row x: i32 end\nreturn row { x = 1, x = 2 }', /Unknown or duplicate record field 'x'/],
	['missing field initializer', 'record row x: i32 y: i32 end\nreturn row { x = 1 }', /initialize every declared field/],
	['positional constructor initializer', 'record row x: i32 end\nreturn row { 1 }', /declared field names/],
	['dynamic constructor initializer key', "record row x: i32 end\nreturn row { ['x'] = 1 }", /declared field names/],
	['unknown fixed field read', 'record row x: i32 end\nlocal r: row = unbox<row>(nil)\nreturn r.missing', /Unknown field 'missing'/],
	['dynamic field read', "record row x: i32 end\nlocal r: row = unbox<row>(nil)\nreturn r['x']", /declared field name/],
	['table as nominal record', 'record row x: i32 end\nlocal r: row = { x = 1 }\nreturn r', /Expected main.row, received table/],
	['other nominal record', 'record first x: i32 end\nrecord second x: i32 end\nlocal a: first = unbox<second>(nil)\nreturn a', /Expected main.first, received main.second/],
	['implicit value fallback', 'record row x: i32 end\nlocal r: value = unbox<row>(nil)\nreturn r', /Expected value, received main.row/],
	['dynamic value in scalar field', 'record row x: i32 end\nlocal source = {}\nreturn row { x = source.x }', /Expected i32, received value/],
	['nonnullable reference initialized with nil', 'record row text: string end\nreturn row { text = nil }', /Expected string, received nil/],
	['nullable scalar', 'record row x: i32? end\nreturn 1', /Only managed references may be nullable/],
	['nullable field access', 'record row next: row? end\nlocal r: row? = nil\nreturn r.next', /nullable reference/],
	['inactive unsigned source type', 'record row x: u32 end\nreturn 1', /Unknown or inactive managed type 'u32'/],
	['inactive array field', 'record row values: i32[2] end\nreturn 1', /not active in R1/],
	['inline recursion', 'struct part next: part end\nrecord owner part: part end\nreturn 1', /Recursive inline layout/],
	['standalone inline value', 'struct point x: i32 end\nlocal p: point = point { x = 1 }\nreturn 1', /containing managed record/],
	['boxed inline struct', 'struct point x: i32 end\nreturn box(point { x = 1 })', /Inline structs cannot be boxed/],
	['dynamic unbox target', 'return unbox<value>(nil)', /concrete scalar or reference type/],
	['unbox arity', 'return unbox<i32>(1, 2)', /exactly one argument/],
	['box arity', 'return box(1, 2)', /exactly one argument/],
	['record metatable', 'record row x: i32 end\nlocal r: row = unbox<row>(nil)\nreturn setmetatable(r, {})', /Table operations do not accept managed records/],
	['record enumeration', 'record row x: i32 end\nlocal r: row = unbox<row>(nil)\nreturn pairs(r)', /Table operations do not accept managed records/],
	['declared result fallthrough', 'local f = function(flag): i32 if flag then return 1 end end\nreturn f(true)', /every completing path/],
	['declared tuple too short', 'local f = function(): (i32, i32) return 1 end\nreturn f()', /different arity/],
	['declared tuple too long', 'local f = function(): i32 return 1, 2 end\nreturn f()', /different arity/],
	['declared tuple wrong element', 'local f = function(): (i32, string) return 1, 2 end\nreturn f()', /Expected string, received i32/],
	['void result returning a value', 'local f = function(): () return 1 end\nreturn f()', /different arity/],
	['typed call missing argument', 'local f = function(n: i32): i32 return n end\nreturn f()', /Typed call expects 1 argument/],
	['typed call extra argument', 'local f = function(n: i32): i32 return n end\nreturn f(1, 2)', /Typed call expects 1 argument/],
	['typed call extra expanded result', 'local pair = function(): (i32, i32) return 1, 2 end\nlocal f = function(n: i32): i32 return n end\nreturn f(pair())', /Typed call expects 1 argument/],
	['raw dereference hides managed record', 'record row x: i32 end\nlocal r: row = unbox<row>(nil)\nlocal p: *word = 16\n*p = r', /unregistered raw memory/],
	['raw index hides managed record', 'record row x: i32 end\nlocal r: row = unbox<row>(nil)\nlocal p: *word = 16\np[0] = r', /unregistered raw memory/],
	['raw member hides managed record', 'struct slot entry: word end\nrecord row x: i32 end\nlocal r: row = unbox<row>(nil)\nlocal p: *slot = 16\np.entry = r', /unregistered raw memory/],
	['MMIO hides boxed managed record', 'record row x: i32 end\nlocal r: row = unbox<row>(nil)\nmem[16] = box(r)', /unregistered raw memory/],
	['raw scalar hides managed table', 'local r: table = {}\nmem32le[16] = r', /unregistered raw memory/],
	['raw scalar hides managed string', "local r: string = 'live'\nmem32le[16] = r", /unregistered raw memory/],
	['inferred result includes fallthrough', 'local f = function(flag) if flag then return 1 end end\nlocal n: i32 = f(true)\nreturn n', /Expected i32, received value/],
];

for (const [name, source, diagnostic] of invalid) {
	test(`managed source rejects ${name}`, () => assert.throws(() => compile(source), diagnostic));
}

for (const optLevel of [0, 3] as const) test(`O${optLevel}: typed tuple expansion obeys the ordinary source result boundaries`, () => {
	const source = `bss result: u32[5]
local pair = function(): (i32, i32) return 3, 5 end
local add = function(a: i32, b: i32): i32 return a + b end
local forward = function(): (i32, i32) return pair() end
local truncated = function(): (i32, i32) return pair(), 7 end
local a: i32, b: i32 = forward()
result[0], result[1], result[2], result[3], result[4] = add(pair()), a, b, truncated()
halt_until_irq`;
	const linked = linkManagedTestSystem(source, optLevel);
	const { cpu, memory } = bootManagedTestSystem(linked);
	runGuestToHalt(cpu, 300_000);
	const address = linked.layout.header.bssAddress + linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	assert.deepEqual(Array.from({ length: 5 }, (_, i) => memory.readMappedWord(address + 4 * i)), [8, 3, 5, 3, 7]);
});

test('record layout has one header, deterministic padding and inline tracing edges', () => {
	const records = validateTypes(`struct point x: i32 y: i32 end
struct links child: node? dynamic: value end
record node position: point links: links alive: bool end
record velocity x: i32 y: i32 end
record stats energy: i32 visits: i32 pulses: i32 end
record row index: i32 x: i32 y: i32 velocity: velocity stats: stats history: table end
return 1`);
	const types = new Map(records.ownTypes().map(type => [type.name, type]));
	assert.deepEqual(['velocity', 'stats', 'row'].map(name => types.get(`main.${name}`)!.bodyBytes), [24, 32, 40]);
	assert.deepEqual(types.get('main.row')!.fields.map(field => field.offset), [0, 4, 8, 12, 16, 20]);
	assert.deepEqual(types.get('main.row')!.edges, [{ offset: 12, kind: 13 }, { offset: 16, kind: 13 }, { offset: 20, kind: 6 }]);
	assert.equal(types.get('main.links')!.bodyBytes, 16);
	assert.equal(types.get('main.node')!.bodyBytes, 48);
	assert.deepEqual(types.get('main.node')!.edges, [{ offset: 8, kind: 13 }, { offset: 16, kind: 255 }]);
});

test('type-only imports permit cyclic managed references and preserve module-private ownership', () => {
	const sources = [
		{ path: 'left', source: "import type { right } from 'right'\nexport record left next: right? end" },
		{ path: 'right', source: "import type { left } from 'left'\nexport record right next: left? end" },
		{ path: 'main', source: "import type { left, left as alias } from 'left'\nrecord root item: left? alias: alias? end\nreturn 1" },
	];
	const records = validateTypes(sources[2].source, sources.slice(0, 2));
	const types = new Map(records.ownTypes().map(type => [type.name, type]));
	assert.equal(types.get('left.left')!.fields[0].type.name, 'right.right');
	assert.equal(types.get('right.right')!.fields[0].type.name, 'left.left');
	assert.equal(types.get('main.root')!.fields[0].type.kind, (K.Record | RECORD_NULLABLE) >>> 0);
	assert.equal(types.get('main.root')!.fields[1].type.name, 'left.left');
	assert.throws(() => compile("import type { secret } from 'owner'\nreturn 1", 3,
		[{ path: 'owner', source: 'record secret x: i32 end' }]), /private to its defining module/);
	assert.throws(() => compile("import type { absent } from 'owner'\nreturn 1", 3,
		[{ path: 'owner', source: 'export record public x: i32 end' }]), /No public type export/);
	assert.throws(() => compile('record owner item: secret end\nreturn 1', 3,
		[{ path: 'other', source: 'struct secret x: i32 end' }]), /Unknown or inactive managed type 'secret'/);
});

test('typed raw scalar sources remain concrete at record boundaries', () => {
	const source = `record row x: i32 end
bss stored: i32
local pointer: *i32 = stored
local read = function(): i32 return *pointer end
local indexed = function(): i32 return pointer[0] end
return read, indexed`;
	const file = { path: 'raw', source };
	const records = new RecordTypes(buildLuaSemanticWorkspaceSnapshot([file], createPathModuleBindingsFixture([file.path])));
	assert.doesNotThrow(() => records.validate());
});

test('typed method calls account for colon receivers, dot calls and extracted methods', () => {
	assert.doesNotThrow(() => validateTypes(`local object = {}
function object:accept(n: i32): i32 return n end
local detached = object.accept
local explicit = function(self, n: i32): i32 return n end
object.explicit = explicit
return object:accept(3), object.accept(object, 4), detached(object, 5), object:explicit(6)`));
	assert.throws(() => validateTypes(`local object = {}
function object:accept(n: i32): i32 return n end
return object.accept(3)`), /Typed call expects 2 argument/);
	assert.throws(() => validateTypes(`local object = {}
function object:accept(n: i32): i32 return n end
return object:accept(3, 4)`), /Typed call expects 2 argument/);
});

test('typed vararg functions retain their explicit dynamic tail and local names retain shadowing', () => {
	assert.doesNotThrow(() => validateTypes(`record row x: i32 end
local setmetatable = function(r: row): i32 return r.x end
local pass = function(n: i32, ...): i32 return n end
return pass(1, 2, 3), setmetatable(unbox<row>(nil))`));
});

test('scalar casts and raw member views provide concrete source types without permitting managed raw storage', () => {
	assert.doesNotThrow(() => validateTypes(`struct storage integer: i32 float: f32 text: string end
bss words: storage
local p: *storage = words
local a: i32 = p.integer
local b: f32 = p.float
local c: i32 = mem32le[16]
local d: f32 = memf32le[20]
local e: i32 = i32(1.0)
local f: f32 = f32(2)
p.text = 'constant pool entry'
p.integer = a + c + e
p.float = b + d + f
return a`));
});

test('type-only imports can bind exact System-owned external descriptors', () => {
	const external: ProgramRecordType = {
		name: 'system/model.node', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0,
		fields: [{ name: 'next', offset: 0, type: { kind: (K.Record | RECORD_NULLABLE) >>> 0, name: 'system/model.node' } }],
		edges: [{ offset: 0, kind: 13 }], exported: true,
	};
	const records = validateTypes("import type { node } from 'system/model'\nrecord owner item: node? end\nreturn 1", [], [external]);
	assert.deepEqual(records.importedTypes(), [external]);
	assert.equal(records.ownTypes()[0].fields[0].type.name, external.name);
	assert.throws(() => validateTypes("import type { node } from 'system/model'\nreturn 1", [], [{ ...external, exported: false }]), /No public type export/);
});

for (const optLevel of [0, 3] as const) test(`O${optLevel}: type-only source and its require dependency never execute an initializer`, () => {
	const source = `import type { row } from 'type_owner'
bss result: u32[3]
local instance: row = row { x = 37 }
result[0] = type_owner_touched == nil and 1 or 0
result[1] = dependency_touched == nil and 1 or 0
result[2] = instance.x
halt_until_irq`;
	const modules = [
		{ path: 'type_owner', source: `export record row x: i32 end
local dependency = require('dependency')
type_owner_touched = 19
return dependency` },
		{ path: 'dependency', source: 'dependency_touched = 23\nreturn {}' },
	];
	const linked = linkManagedTestSystem(source, optLevel, modules);
	const { cpu, memory } = bootManagedTestSystem(linked);
	runGuestToHalt(cpu, 300_000);
	const address = linked.layout.header.bssAddress + linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	assert.deepEqual(Array.from({ length: 3 }, (_, i) => memory.readMappedWord(address + 4 * i)), [1, 1, 37]);
});
