import { integerConstant, parseNumberConstant } from '../../toolchain/ts/lua/number';
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../toolchain/ts/lua/compiler';
import { LuaSemanticWorkspace } from '../../toolchain/ts/lua/semantic/model';
import type { StaticBindings } from '../../toolchain/ts/lua/static/constants';
import { LuaCompileError } from '../../toolchain/ts/lua/errors';
import { visitStaticStorageInitializer } from '../../toolchain/ts/lua/static/initializers';
import { evaluateStaticBinaryOperator, evaluateStaticUnaryOperator } from '../../toolchain/ts/lua/static/scalar';
import { indexedStructType, StructTypes } from '../../toolchain/ts/lua/static/struct_types';
import { LuaBinaryOperator, LuaSyntaxKind, LuaUnaryOperator } from '../../toolchain/ts/lua/syntax/ast';
import { linkSystemBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { valueInteger } from '../../machine/ts/machine/cpu/values/value';
import { createTestSystemCpu, writeTestBlua32Rom } from '../../tests/helpers/blua32';
import { materializeCpuCompletionValues, runGuestToHalt } from '../../tests/helpers/cpu_test_harness';
import { createPathModuleBindingsFixture } from '../../tests/helpers/semantic_test_harness';

const noExternalBindings: StaticBindings = { value: () => undefined, storage: () => undefined };

for (const optLevel of [3] as const) for (const [expression, admitted] of [
	['2 + 3', true], ['true and 2', false], ['1 and 2', false], ['false or 2', false],
	['1 + (true and 2)', false], ['amount', true], ['#("abc")', true],
] as const) test(`O${optLevel}: source initializer admission agrees with compiler for ${expression}`, () => {
	const source = `local amount<const> = true and 2
struct item
	caption: string
	count: word
end
rodata entry: item = { caption = 'visible', count = ${expression} }
return entry`;
	const parsed = parseLuaChunk(source, 'initializers');
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['initializers.lua']));
	const file = workspace.updateFile('initializers.lua', source), snapshot = workspace.getSnapshot();
	const types = new StructTypes(snapshot, noExternalBindings);
	const entry = file.decls.find(declaration => declaration.name === 'entry')!;
	const declaration = snapshot.symbolResolver.staticDeclarations.storage(entry);
	assert.ok(declaration.kind === LuaSyntaxKind.RodataDeclarationStatement);
	let compilerAccepts = true;
	try { compileLuaChunkToProgram(parsed.chunk, [], { entrySource: source, programDomain: 'system', optLevel }); }
	catch { compilerAccepts = false; }
	assert.equal(compilerAccepts, admitted);
	const text: string[] = [];
	const read = () => visitStaticStorageInitializer(file, types.storage(entry), declaration.initializer, '.rodata', types.constants,
		(_offset, _type, _expression, value) => { if (value.kind === 'string') text.push(value.value); });
	if (compilerAccepts) {
		assert.doesNotThrow(read);
		assert.deepEqual(text, ['visible']);
	} else assert.throws(read);
});

for (const optLevel of [3] as const) test(`O${optLevel}: numeric evaluation retains linker operands and order`, () => {
	const source = `local a<const> = require('a')
local b<const> = require('b')
return -a.a_len, ~a.a_len, a.a_len + 4, 4 - a.a_len, a.a_len - a.a_len, a.a_len + b.b_len`;
	const a = 'module<const>\nlocal a_len<const> = 6156\nreturn { a_len = a_len }';
	const b = 'module<const>\nlocal b_len<const> = 8\nreturn { b_len = b_len }';
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source, 'entry').chunk, [
		{ path: 'a', source: a, chunk: parseLuaChunk(a, 'a').chunk, linkValues: new Map([['a_len', 6156]]) },
		{ path: 'b', source: b, chunk: parseLuaChunk(b, 'b').chunk, linkValues: new Map([['b_len', 8]]) },
	], { entrySource: source, programDomain: 'system', optLevel });
	// The linker evaluates every expression over the data object symbols the exports name.
	const symbol = (name: string) => ({ rodata: { bytes: new Uint8Array(4), symbols: [{ name, offset: 0, byteCount: 4, alignment: 4 }] },
		data: { bytes: new Uint8Array(0), symbols: [] }, storageRelocs: [] });
	const linked = linkSystemBlua32Image(encodeCompiledProgramObject(compiled), compiled.metadata, PSX_MACHINE_SPEC.ramBytes,
		[symbol('a_len'), symbol('b_len')]);
	const x = linked.dataSymbols.get('a_len')!.address, y = linked.dataSymbols.get('b_len')!.address;
	const { cpu } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	runGuestToHalt(cpu, 100000);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [-x, ~x, x + 4, 4 - x, 0, x + y].map(valueInteger));
});

for (const optLevel of [3] as const) test(`O${optLevel}: static f32 initialization retains target rounding and negative zero`, () => {
	const source = 'rodata values: f32[2] = { 1 / 3, -0.0 }\nreturn values';
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source, 'float').chunk, [], { entrySource: source, programDomain: 'system', optLevel });
	assert.deepEqual([...encodeCompiledProgramObject(compiled).sections.rodata.bytes], [171, 170, 170, 62, 0, 0, 0, 128]);
});

for (const optLevel of [3] as const) test(`O${optLevel}: numeric admission visits the right operand after an unresolved left operand`, () => {
	const source = 'local x = 3\ndata y: word = x + sizeof(nope)\nreturn y';
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['eager.lua']));
	const file = workspace.updateFile('eager.lua', source), snapshot = workspace.getSnapshot();
	const types = new StructTypes(snapshot, noExternalBindings), entry = file.decls.find(declaration => declaration.name === 'y')!;
	const declaration = snapshot.symbolResolver.staticDeclarations.storage(entry);
	assert.ok(declaration.kind === LuaSyntaxKind.DataDeclarationStatement);
	assert.throws(() => compileLuaChunkToProgram(parseLuaChunk(source, 'eager').chunk, [], {
		entrySource: source, programDomain: 'system', optLevel,
	}), /Unknown struct type 'nope'/);
	assert.throws(() => visitStaticStorageInitializer(file, types.storage(entry), declaration.initializer, '.data', types.constants, () => {}),
		(error: unknown) => error instanceof LuaCompileError && error.message.includes("Unknown struct type 'nope'"));
});

for (const optLevel of [3] as const) for (const declaredFirst of [true, false])
	test(`O${optLevel}: source initializers honor the lexical order of a static array reference (${declaredFirst})`, () => {
		const array = 'rodata sizes: word[2] = {1,2}\n';
		const source = `struct item\n caption: string\n count: word\nend\n${declaredFirst ? array : ''}`
			+ `rodata entry: item = { caption = 'visible', count = #sizes }\n${declaredFirst ? '' : array}return entry`;
		const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['order.lua']));
		const file = workspace.updateFile('order.lua', source), snapshot = workspace.getSnapshot();
		const types = new StructTypes(snapshot, noExternalBindings), entry = file.decls.find(declaration => declaration.name === 'entry')!;
		const declaration = snapshot.symbolResolver.staticDeclarations.storage(entry);
		assert.ok(declaration.kind === LuaSyntaxKind.RodataDeclarationStatement);
		const compile = () => compileLuaChunkToProgram(parseLuaChunk(source, 'order').chunk, [], { entrySource: source, programDomain: 'system', optLevel });
		const prove = () => visitStaticStorageInitializer(file, types.storage(entry), declaration.initializer, '.rodata', types.constants, () => {});
		if (declaredFirst) { assert.doesNotThrow(compile); assert.doesNotThrow(prove); }
		else { assert.throws(compile); assert.throws(prove); }
	});

test('source layouts and dimension constants require only the immutable semantic snapshot', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['layout.lua']));
	const file = workspace.updateFile('layout.lua', `local width<const> = 2
struct record
	tag: u8
	label: string
	rows: word[width][3]
end
rodata records: record[] = {
	{ tag = 1, label = 'first', rows = {{1, 2, 3}, {4, 5, 6}} },
	{ tag = 2, label = 'second', rows = {{7, 8, 9}, {10, 11, 12}} },
}
return sizeof(record), offsetof(record.rows), #records`);
	const snapshot = workspace.getSnapshot();
	const types = new StructTypes(snapshot, noExternalBindings);
	const declaration = file.decls.find(declaration => declaration.name === 'records')!;
	const storage = types.storage(declaration);
	assert.equal(types.storage(declaration), storage);
	assert.equal(storage.size, 64);
	assert.deepEqual(storage.dimensions, [2]);
	const record = indexedStructType(storage);
	assert.equal(record.struct, storage.baseStruct);
	assert.equal(record.struct!.fields.get('label')!.access!.kind, 'const_pool');
	const rows = record.struct!.fields.get('rows')!;
	assert.equal(rows.offset, 8);
	assert.deepEqual(indexedStructType(rows.type).dimensions, [3]);
	const statement = file.chunk.body.get(file.chunk.body.length - 1);
	assert.ok(statement.kind === LuaSyntaxKind.ReturnStatement);
	assert.deepEqual(statement.expressions.map(expression => types.constants.evaluate(file, expression)),
		[{ kind: 'number', value: integerConstant(32) }, { kind: 'number', value: integerConstant(8) }, { kind: 'number', value: integerConstant(2) }]);
});

test('static scalar operators use BLua UTF-8, numeric formatting, and tagged symbol semantics', () => {
	const joined = evaluateStaticBinaryOperator(LuaBinaryOperator.Concat,
		{ kind: 'string', value: '\xc3\xa9' }, { kind: 'number', value: parseNumberConstant('4294967296.0')! });
	assert.ok(joined?.kind === 'string');
	assert.equal(joined.value.slice(0, 2), '\xc3\xa9');
	assert.equal(Math.fround(Number(joined.value.slice(2))), 4294967296);
	assert.deepEqual(evaluateStaticUnaryOperator(LuaUnaryOperator.Length, { kind: 'string', value: '\xc3\xa9\xf0\x9f\xaa\x90' }),
		{ kind: 'number', value: integerConstant(6) });
	assert.deepEqual(evaluateStaticBinaryOperator(LuaBinaryOperator.FloorDivide,
		{ kind: 'number', value: integerConstant(-7) }, { kind: 'number', value: integerConstant(3) }), { kind: 'number', value: integerConstant(-3) });
	const address = { kind: 'rodata_addr' as const, symbolHandle: 'owned-symbol' };
	assert.deepEqual(evaluateStaticUnaryOperator(LuaUnaryOperator.Not, address), { kind: 'boolean', value: false });
	assert.equal(evaluateStaticBinaryOperator(LuaBinaryOperator.Equal, address, address), undefined);
});

test('binding admission preserves external symbol identity through short-circuit expressions', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['identity.lua']));
	const file = workspace.updateFile('identity.lua', 'return external.value or 3, external.value and external.value, not external.value');
	const address = { kind: 'link_value' as const, modulePath: 'external', expression: { kind: 'number', value: integerConstant(0) } };
	const types = new StructTypes(workspace.getSnapshot(), { value: () => address, storage: () => undefined });
	const statement = file.chunk.body.get(0);
	assert.ok(statement.kind === LuaSyntaxKind.ReturnStatement);
	assert.equal(types.constants.evaluate(file, statement.expressions[0]), address);
	assert.equal(types.constants.evaluate(file, statement.expressions[1]), address);
	assert.deepEqual(types.constants.evaluate(file, statement.expressions[2]), { kind: 'boolean', value: false });
});

for (const source of [
	'local n = 2\nreturn sizeof(word[n])',
	'rodata count: word = 2\nreturn sizeof(word[count])',
	'rodata counts: word[1] = {2}\nreturn sizeof(word[counts[0]])',
	'rodata count: word = 2\nlocal pointer<const>: *word = count\nreturn sizeof(word[*pointer])',
]) for (const optLevel of [3] as const) test(`O${optLevel}: compiler dimensions do not admit authored lvalue loads: ${source}`, () => {
	assert.throws(() => compileLuaChunkToProgram(parseLuaChunk(source, 'dimension').chunk, [], {
		entrySource: source, programDomain: 'system', optLevel,
	}), /Struct array length must be a positive compile-time integer/);
});

test('layout source failures carry the authored file and span', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['invalid.lua']));
	const file = workspace.updateFile('invalid.lua', 'rodata count: missing = {value = 3}');
	const types = new StructTypes(workspace.getSnapshot(), noExternalBindings);
	const declaration = file.decls.find(declaration => declaration.name === 'count')!;
	const typeRef = workspace.getSnapshot().symbolResolver.staticDeclarations.storage(declaration).typeRef;
	assert.throws(() => types.storage(declaration), (error: unknown) => {
		assert.ok(error instanceof LuaCompileError);
		assert.deepEqual(error.diagnostics.map(diagnostic => [diagnostic.code, diagnostic.range]),
			[['struct-type', file.chunk.locations.range(typeRef.span)]]);
		return true;
	});
});

test('failed source queries release active layout, storage, and constant recursion markers', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['retry.lua']));
	const file = workspace.updateFile('retry.lua', `local width<const> = sizeof(missing)
struct broken
	value: word[width]
end
bss bad: broken
bss good: word[2]`);
	const types = new StructTypes(workspace.getSnapshot(), noExternalBindings);
	const bad = file.decls.find(declaration => declaration.name === 'bad')!;
	const good = file.decls.find(declaration => declaration.name === 'good')!;
	for (let attempt = 0; attempt < 3; attempt++) {
		assert.throws(() => types.storage(bad), (error: unknown) => {
			assert.ok(error instanceof LuaCompileError);
			assert.match(error.message, /Unknown struct type 'missing'/);
			return true;
		});
		assert.equal(types.storage(good).size, 8);
	}
});
