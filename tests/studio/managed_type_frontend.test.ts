import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseLuaChunk, parseLuaChunkWithRecovery, updateLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { LuaSyntaxKind, type LuaCallExpression } from '../../toolchain/ts/lua/syntax/ast';
import { walkLuaAst } from '../../toolchain/ts/lua/syntax/ast/traversal';
import { buildLuaFileSemanticData, buildLuaSemanticWorkspaceSnapshot, LuaSemanticWorkspace } from '../../toolchain/ts/lua/semantic/model';
import { computeLuaProjectDiagnostics } from '../../toolchain/ts/lua/semantic/diagnostics';
import { findLuaSemanticOccurrenceAt } from '../../toolchain/ts/lua/semantic/position_query';
import { buildLuaSemanticFrontendFromSnapshot } from '../../toolchain/ts/lua/semantic/frontend';
import { SourceChangeMap } from '../../toolchain/ts/text/source_changes';
import { createPathModuleBindingsFixture } from '../helpers/lua_semantic_project';

test('record syntax retains concrete annotations, nullable references and separate type imports', () => {
	const source = `export struct point x: i32 y: i32 end
export record row position: point next: row? history: table end
import type { row as other, point } from 'model'
local convert = function(input: value, count: i32): (other?, i32)
	local output<const>: other? = unbox<other?>(input)
	return output, count
end
local ignored = function(): () end
local raw: *point = 0
return convert`;
	const chunk = parseLuaChunk(source, 'consumer.lua').chunk;
	assert.equal(chunk.body.hasNominalTypes, true);
	const [inline, record, imported, declaration, empty, pointer] = [...chunk.body];
	assert.equal(inline.kind, LuaSyntaxKind.StructDeclarationStatement);
	assert.equal(record.kind, LuaSyntaxKind.RecordDeclarationStatement);
	assert.equal(imported.kind, LuaSyntaxKind.TypeImportStatement);
	if (inline.kind !== LuaSyntaxKind.StructDeclarationStatement || record.kind !== LuaSyntaxKind.RecordDeclarationStatement
		|| imported.kind !== LuaSyntaxKind.TypeImportStatement || declaration.kind !== LuaSyntaxKind.LocalAssignmentStatement
		|| empty.kind !== LuaSyntaxKind.LocalAssignmentStatement || pointer.kind !== LuaSyntaxKind.LocalAssignmentStatement) throw new Error('unexpected syntax');
	assert.equal(inline.exported, true);
	assert.equal(record.exported, true);
	assert.deepEqual(record.fields.map(field => [field.name, field.typeRef.name, field.typeRef.nullable]), [
		['position', 'point', undefined], ['next', 'row', true], ['history', 'table', undefined],
	]);
	assert.deepEqual(imported.bindings.map(binding => [binding.importedName, binding.name.name]), [['row', 'other'], ['point', 'point']]);
	assert.equal(imported.modulePath, 'model');
	const fn = declaration.values[0];
	const noResults = empty.values[0];
	if (fn.kind !== LuaSyntaxKind.FunctionExpression || noResults.kind !== LuaSyntaxKind.FunctionExpression) throw new Error('expected function');
	assert.deepEqual(fn.parameters.map(parameter => parameter.typeRef?.name), ['value', 'i32']);
	assert.deepEqual(fn.resultTypes?.map(type => [type.name, type.nullable]), [['other', true], ['i32', undefined]]);
	assert.deepEqual(noResults.resultTypes, []);
	const local = fn.body.body.get(0);
	if (local.kind !== LuaSyntaxKind.LocalAssignmentStatement) throw new Error('expected local');
	assert.equal(local.names[0].typeRef?.nullable, true);
	assert.equal(local.pointerTypeRefs[0], null);
	const cast = local.values[0];
	if (cast.kind !== LuaSyntaxKind.CallExpression) throw new Error('expected unbox');
	assert.equal(cast.typeArgument?.name, 'other');
	assert.equal(cast.typeArgument?.nullable, true);
	assert.equal(pointer.names[0].typeRef, undefined);
	assert.equal(pointer.pointerTypeRefs[0]?.name, 'point');
});

test('managed constructors and typed intrinsics have no runtime call or lexical capture', () => {
	const source = `record row x: i32 end
local row = function(v) return v end
local make = function(v: i32): row return row { x = v } end
local cast = function(v: value): row return unbox<row>(v) end
return row({ x = 1 }), make(2), cast(box(make(3)))`;
	const file = buildLuaFileSemanticData(source, 'namespace.lua');
	assert.equal(file.syntaxError, null);
	const type = file.decls.find(decl => decl.typeKind === 'record')!;
	assert.ok(type);
	assert.equal(type.isGlobal, false);
	assert.ok(file.scopes.every(scope => !scope.declarations.some(decl => decl.id === type.id)));
	assert.ok(file.functionValueFlows.every(flow => !flow.declarationIds.includes(type.id)));
	assert.ok(file.refs.filter(ref => ref.referenceKind === 'type').every(ref => ref.binding === undefined));
	assert.deepEqual(file.refs.filter(ref => ref.referenceKind === 'intrinsic').map(ref => ref.name), ['unbox', 'box']);
	assert.ok(!file.callSites.some(site => site.expression.typeArgument !== undefined));
	assert.ok(!file.callSites.some(site => site.expression.argumentList === null));
	const rowCall = file.callSites.find(site => site.expression.callee.kind === LuaSyntaxKind.IdentifierExpression && site.expression.callee.name === 'row')!;
	assert.equal(rowCall.reference?.binding?.root.kind, 'declaration');
	assert.deepEqual(computeLuaProjectDiagnostics([{ path: file.file, source }], createPathModuleBindingsFixture([file.file])).get(file.file), []);
});

test('type imports discover modules without adding a require call or runtime value', () => {
	const sources = [
		{ path: 'model.lua', source: 'export record row x: i32 end' },
		{ path: 'consumer.lua', source: "import type { row } from 'model'\nlocal make = function(x: i32): row return row { x = x } end\nreturn make" },
	];
	const bindings = createPathModuleBindingsFixture(sources.map(source => source.path));
	const snapshot = buildLuaSemanticWorkspaceSnapshot(sources, bindings);
	const consumer = snapshot.files.find(file => file.file === 'consumer.lua')!;
	assert.deepEqual(consumer.moduleReferences.map(reference => reference.value), ['model']);
	assert.equal(consumer.callSites.length, 0);
	assert.equal(consumer.callValues.length, 0);
	assert.equal(consumer.globalStorageDecls.length, 0);
	assert.equal(consumer.decls.find(decl => decl.name === 'row')?.typeKind, 'import');
	const occurrence = findLuaSemanticOccurrenceAt(consumer, 2, 32)!;
	assert.equal(occurrence.kind, 'reference');
	if (occurrence.kind !== 'reference') throw new Error('expected type occurrence');
	assert.equal(occurrence.reference.referenceKind, 'type');
	assert.equal(snapshot.symbolResolver.getDeclaration(snapshot.symbolResolver.resolveReference(occurrence.reference)!).typeKind, 'import');
	assert.deepEqual([...computeLuaProjectDiagnostics(sources, bindings).values()], [[], []]);
});

test('runtime shadowing applies to ordinary conversions while typed unbox stays intrinsic', () => {
	const file = buildLuaFileSemanticData(`local box = function(v) return v end
local i32 = box
local f32 = box
local unbox = box
return box(1), i32(2), f32(3), unbox(4), unbox<i32>(5)`, 'shadow.lua');
	assert.equal(file.syntaxError, null);
	assert.deepEqual(file.callSites.map(site => (site.expression.callee as { name: string }).name), ['box', 'i32', 'f32', 'unbox']);
	assert.equal(file.refs.filter(ref => ref.referenceKind === 'intrinsic').length, 1);
	assert.equal(file.refs.find(ref => ref.referenceKind === 'intrinsic')?.name, 'unbox');
	const frontend = buildLuaSemanticFrontendFromSnapshot(buildLuaSemanticWorkspaceSnapshot(
		[{ path: file.file, source: file.source, analysis: file }], createPathModuleBindingsFixture([file.file])));
	const intrinsic = [...file.referencesBySyntax.entries()].find(([, ref]) => ref.referenceKind === 'intrinsic')![0];
	assert.equal(frontend.getFile(file.file).getReference(intrinsic)?.kind, 'reserved_intrinsic');
});

test('managed declarations are module-only while nested raw structs retain lexical ownership', () => {
	for (const declaration of ['record row x: i32 end', "import type { row } from 'model'", 'export struct point x: i32 end']) {
		const source = `local f = function() ${declaration} end\nreturn f`;
		const diagnostics = computeLuaProjectDiagnostics([{ path: 'nested.lua', source }], createPathModuleBindingsFixture(['nested.lua'])).get('nested.lua')!;
		assert.ok(diagnostics.some(diagnostic => diagnostic.message.includes('module scope')), declaration);
	}
	const source = 'struct point x: word end\nlocal f = function() struct point x: word[2] end return sizeof(point) end\nreturn f';
	const file = buildLuaFileSemanticData(source, 'raw.lua');
	assert.equal(file.syntaxError, null);
	assert.equal(file.chunk.body.hasNominalTypes, false);
	const types = file.decls.filter(decl => decl.typeKind === 'struct');
	assert.equal(types.length, 2);
	assert.notEqual(types[0].scope, types[1].scope);
	assert.deepEqual(computeLuaProjectDiagnostics([{ path: file.file, source }], createPathModuleBindingsFixture([file.file])).get(file.file), []);
});

test('incremental statement summaries and type references survive reuse and invalidate namespace changes', () => {
	const padding = 'do end\n'.repeat(80);
	const source = `local row = function(v) return v end\n${padding}local make = function() return row { x = 1 } end\n${padding}return make`;
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture(['reuse.lua']));
	const before = workspace.updateFile('reuse.lua', source);
	assert.equal(before.callSites.length, 1);
	const added = 'record row x: i32 end\n';
	const changes = SourceChangeMap.unchanged(source.length).append([{ offset: 0, deletedLength: 0, insertedLength: added.length }]);
	const after = workspace.updateFile('reuse.lua', added + source, changes);
	assert.equal(after.callSites.length, 0);
	assert.equal(after.chunk.body.hasNominalTypes, true);
	assert.ok(after.refs.some(ref => ref.referenceKind === 'type' && ref.name === 'row'));
	const comment = '-- unchanged body\n';
	const next = updateLuaChunk(after.chunk, comment + added + source,
		SourceChangeMap.unchanged(added.length + source.length).append([{ offset: 0, deletedLength: 0, insertedLength: comment.length }]));
	assert.equal(next.syntaxError, null);
	assert.equal(next.chunk.body.hasNominalTypes, true);
	const ordinary = parseLuaChunk('local plain = function(value) return value end', 'plain.lua').chunk;
	assert.equal(ordinary.body.hasNominalTypes, false);
	const declaration = ordinary.body.get(0);
	if (declaration.kind !== LuaSyntaxKind.LocalAssignmentStatement || declaration.values[0].kind !== LuaSyntaxKind.FunctionExpression) throw new Error('expected function');
	assert.equal(Object.hasOwn(declaration.values[0], 'resultTypes'), false);
	assert.equal(Object.hasOwn(declaration.values[0].parameters[0], 'typeRef'), false);
});

test('managed names preserve the lowercase language contract and recover after malformed type syntax', () => {
	for (const source of ['record Row x: i32 end', 'local value: Table = {}', "import type { Row } from 'model'"]) {
		assert.throws(() => parseLuaChunk(source, 'uppercase.lua'), /Upper-case identifiers are not allowed/);
	}
	const recovery = parseLuaChunkWithRecovery('local broken: = 3\nrecord row x: i32 end\nlocal valid: row = row { x = 1 }', 'recovery.lua');
	assert.ok(recovery.syntaxError);
	assert.ok([...recovery.chunk.body].some(statement => statement.kind === LuaSyntaxKind.RecordDeclarationStatement));
	assert.equal(recovery.chunk.body.hasNominalTypes, true);
});

test('all runtime_bench managed source owners parse through the production grammar', () => {
	const owners = ['carts/runtime_bench/model.lua', 'carts/runtime_bench/actor.lua', 'carts/runtime_bench/simulation.lua',
		'carts/runtime_bench/presentation.lua', 'carts/runtime_bench/entry.lua',
		'tests/benchmarks/blua32_redesign/world.lua', 'tests/carts/runtime_bench/determinism_assert.lua'];
	for (const owner of owners) {
		const chunk = parseLuaChunk(readFileSync(owner, 'utf8'), owner).chunk;
		assert.equal(chunk.body.hasNominalTypes, true, owner);
		const calls: LuaCallExpression[] = [];
		walkLuaAst(chunk, node => { if (node.kind === LuaSyntaxKind.CallExpression && node.typeArgument) calls.push(node); });
		if (!owner.endsWith('/model.lua')) assert.ok(calls.length > 0, owner);
	}
});

test('call arity diagnostics distinguish open result expansion from parenthesized results', () => {
	const prefix = 'local pair = function(): (i32, i32) return 1, 2 end\nlocal add = function(a: i32, b: i32): i32 return a + b end\n';
	const diagnose = (suffix: string) => computeLuaProjectDiagnostics([{ path: 'tuple.lua', source: prefix + suffix }],
		createPathModuleBindingsFixture(['tuple.lua'])).get('tuple.lua')!;
	assert.deepEqual(diagnose('return add(pair())'), []);
	assert.deepEqual(diagnose('return function(...) return add(...) end'), []);
	assert.match(diagnose('return add((pair()))')[0].message, /expects 2 arguments, but 1 was provided/);
});
