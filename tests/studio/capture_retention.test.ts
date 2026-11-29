import { blua32RomStrings } from '../../toolchain/ts/rompack/blua32_rom_strings';
import { linkManagedTestSystem } from '../helpers/managed_system';
import { LexicalDeclarationKind } from '../../toolchain/ts/lua/compiler/declaration_kind';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../toolchain/ts/lua/compiler';
import { LuaCaptureLayout } from '../../toolchain/ts/lua/compiler/capture_layout';
import { LuaSourceCorrespondence } from '../../toolchain/ts/lua/semantic/source_correspondence';
import { linkCartBlua32Image, type LinkedCartBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { buildBlua32ExecutionRevision } from '../../toolchain/ts/rompack/blua32_revision';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { parseLuaChunk } from '../helpers/cpu_test_harness';

const bios = linkManagedTestSystem('return {}', 3).biosImports;
const PATH = 'retention.lua';
const ADDRESS = CART_ROM_BASE + 0x100;

function compile(source: string, baseline?: { sources: ReadonlyMap<string, string>; linked: LinkedCartBlua32Image }, optLevel: 0 | 3 = 3,
	modules: readonly { path: string; source: string }[] = []) {
	const sources = new Map([[PATH, source], ...modules.map(module => [module.path, module.source] as const)]);
	const correspondence = new LuaSourceCorrespondence(baseline ? baseline.sources : new Map(), sources);
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source, PATH), modules.map(module => ({ ...module, chunk: parseLuaChunk(module.source, module.path) })), {
		entrySource: source, programDomain: 'cart', biosFunctions: bios.functions, optLevel,
		captureLayout: baseline ? new LuaCaptureLayout(baseline.linked.symbols.metadata, correspondence) : undefined,
	});
	const linked = linkCartBlua32Image(
		bios, encodeCompiledProgramObject(compiled), compiled.metadata, ADDRESS, PSX_MACHINE_SPEC.ramBytes,
		baseline ? { image: baseline.linked.layout, symbols: baseline.linked.symbols, captureSources: correspondence } : undefined,
	);
	return { source, sources, compiled, linked, correspondence };
}

function prove(previous: ReturnType<typeof compile>, fresh: ReturnType<typeof compile>) {
	return buildBlua32ExecutionRevision(previous.linked.layout, previous.linked.symbols,
		previous.sources, fresh.linked, fresh.sources, fresh.correspondence);
}

function names(revision: ReturnType<typeof compile>, suffix: string) {
	const metadata = revision.linked.symbols.metadata;
	const index = metadata.functionIds.findIndex(id => id.endsWith(suffix));
	assert.notEqual(index, -1, suffix);
	return metadata.upvalueBindingsByFunction[index].map(slot => metadata.lexicalDeclarations[slot].name);
}

test('a live lexical function Cell is kept when an edit removes its last value escape', () => {
	const before = `local function increment(value) return value + 1 end
local function read(value) return increment(value) end
return read, increment`;
	const after = before.replace('return read, increment', 'return read');
	const installed = compile(before);
	assert.deepEqual(names(installed, '/local:read'), ['increment']);
	const fresh = compile(after);
	assert.deepEqual(names(fresh, '/local:read'), []);
	const live = compile(after, installed);
	assert.deepEqual(names(live, '/local:read'), ['increment']);
	assert.doesNotThrow(() => prove(installed, live));
});

test('live capture prefixes survive removal, permutation, complete disuse and repeated undo', () => {
	const before = 'local first = 11\nlocal second = 22\nfunction read() return first, second end';
	let previous = compile(before);
	for (const body of ['second', 'second, first', '9', 'first, second', 'second']) {
		const fresh = compile(before.replace('return first, second', `return ${body}`), previous);
		assert.deepEqual(names(fresh, '/decl:read'), ['first', 'second']);
		assert.doesNotThrow(() => prove(previous, fresh));
		previous = fresh;
	}
	assert.deepEqual(names(compile(before.replace('return first, second', 'return second')), '/decl:read'), ['second']);
});

test('receiver and parameter roles retain real bound locals after body edits', () => {
	const before = `local object = { value = 2 }
function object:make(value)
	return function() return self.value, value end
end
return object:make(7)`;
	const initial = compile(before);
	const fresh = compile('\n' + before.replace('return self.value, value', 'return value'), initial);
	assert.doesNotThrow(() => prove(initial, fresh));
	const { metadata } = fresh.compiled;
	const capturedRoles = metadata.upvalueBindingsByProto.flat().map(index => metadata.lexicalDeclarations[index].kind);
	assert.deepEqual(capturedRoles, [LexicalDeclarationKind.Receiver, LexicalDeclarationKind.Parameter]);
	assert.equal(metadata.lexicalDeclarations.find(local => local.name === 'object')!.kind, LexicalDeclarationKind.Local);
});

test('new live captures still reject instead of inventing missing cells', () => {
	const before = 'local first = 1\nlocal second = 2\nfunction read() return first end';
	const initial = compile(before);
	const fresh = compile(before.replace('return first', 'return first, second'), initial);
	assert.throws(() => prove(initial, fresh), /cannot change closure identity/);
});

test('removed or reparented defining locals reject before lowering', () => {
	const before = 'local state = 1\nfunction read() return state end';
	const initial = compile(before);
	assert.throws(() => compile('function read() return 4 end', initial), /cannot map captured declaration/);
	assert.throws(() => compile('do\n' + before + '\nend', initial), /cannot map captured declaration/);
});

test('tombstone declarations follow source shifts and can revive without reinterpreting cells', () => {
	const before = 'local state = 3\nfunction read() return state end';
	const initial = compile(before);
	const removed = compile('local extra = {}\nlocal state = 3', initial);
	assert.equal(removed.linked.symbols.metadata.lexicalDeclarations[0].definition!.start.line, 2);
	const shifted = compile('\n' + removed.source, removed);
	assert.equal(shifted.linked.symbols.metadata.lexicalDeclarations[0].definition!.start.line, 3);
	const revived = compile(shifted.source + '\nfunction read() return state + 1 end', shifted);
});

test('a removed origin never aliases a later same-name local at its old source coordinates', () => {
	const initial = compile('local state = 3\nfunction read() return state end');
	const removed = compile('local other = 4', initial);
	assert.equal(removed.linked.symbols.metadata.lexicalDeclarations[0].definition, null);
	const replacement = compile('local state = 90', removed);
	assert.equal(replacement.linked.symbols.metadata.lexicalDeclarations[0].definition, null);
	assert.throws(() => compile(replacement.source + '\nfunction read() return state end', replacement), /defining declaration was removed/);
});

test('new anonymous closures do not steal the reserved identity at an earlier source position', () => {
	const before = 'local state = 3\nlocal functions = {}\nfunctions[1] = function() return state end\nreturn functions';
	const initial = compile(before);
	const after = before.replace('functions[1]', 'functions[2] = function() return 90 end\nfunctions[1]');
	const fresh = compile(after, initial);
	prove(initial, fresh);
	const oldIndex = initial.compiled.metadata.protoIds.findIndex(id => id.includes('/anon:'));
	const id = initial.compiled.metadata.protoIds[oldIndex];
	const newIndex = fresh.compiled.metadata.protoIds.indexOf(id);
	assert.notEqual(newIndex, -1);
	assert.equal(fresh.compiled.metadata.functionDefinitionsByProto[newIndex]!.start.line, 4);
	assert.equal(new Set(fresh.compiled.metadata.protoIds).size, fresh.compiled.metadata.protoIds.length);
});

test('same anonymous source coordinates in different modules keep separate function owners', () => {
	const entrySource = "local first = require('first')\nlocal second = require('second')\nreturn first.make(7)(), second.make(8)()";
	const firstSource = 'local owner = {}\nfunction owner.make(state) return function() return state end end\nreturn owner';
	const secondSource = firstSource;
	const modules = [
		{ path: 'first', source: firstSource, chunk: parseLuaChunk(firstSource, 'first') },
		{ path: 'second', source: secondSource, chunk: parseLuaChunk(secondSource, 'second') },
	];
	const entry = parseLuaChunk(entrySource, 'entry');
	const initial = compileLuaChunkToProgram(entry, modules, { entrySource, programDomain: 'cart', biosFunctions: bios.functions, optLevel: 3 });
	const linked = linkCartBlua32Image(bios, encodeCompiledProgramObject(initial), initial.metadata, ADDRESS, PSX_MACHINE_SPEC.ramBytes);
	const sources = new Map([['entry', entrySource], ['first', firstSource], ['second', secondSource]]);
	const fresh = compileLuaChunkToProgram(entry, modules, {
		entrySource, programDomain: 'cart', biosFunctions: bios.functions, optLevel: 3,
		captureLayout: new LuaCaptureLayout(linked.symbols.metadata, new LuaSourceCorrespondence(sources, sources)),
	});
	assert.deepEqual(fresh.metadata.protoIds, initial.metadata.protoIds);
});

test('retained linking preserves an installed String address after its last literal use disappears', () => {
	const first = compile("return 'prior-key'");
	const oldKey = [...blua32RomStrings(first.linked.layout)].find(record => record.value === 'prior-key')!;
	const second = compile("return 'new-literal', 'other-literal'", first);
	const retained = [...blua32RomStrings(second.linked.layout)].find(record => record.value === 'prior-key')!;
	assert.equal(retained.address, oldKey.address);
});
