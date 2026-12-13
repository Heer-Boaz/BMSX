import { valueBool, valueInteger } from '../../machine/ts/machine/cpu/values/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compileLuaSource, runCompiledLua } from '../helpers/cpu_test_harness';
import { LexicalDeclarationKind } from '../../toolchain/ts/lua/compiler/declaration_kind';
import type { LexicalDeclarationDebug, ProgramMetadata } from '../../toolchain/ts/lua/compiler/program';
import { blua32OuterDeclarationInScope } from '../../toolchain/ts/rompack/blua32_symbols';

const PATH = 'capture_bindings.lua';

/** The enclosing declaration each name resolves to inside a function: the latest visible-from wins. */
function outerDeclarations(metadata: ProgramMetadata, protoIndex: number): LexicalDeclarationDebug[] {
	const definition = metadata.functionDefinitionsByProto[protoIndex]!;
	const inside = { path: definition.path, start: definition.end, end: definition.end };
	const byName = new Map<string, LexicalDeclarationDebug>();
	for (const declaration of metadata.lexicalDeclarations) {
		if (!blua32OuterDeclarationInScope(declaration, metadata.protoIds[protoIndex], inside)) continue;
		const current = byName.get(declaration.name);
		if (current === undefined || declaration.scope.start.line > current.scope.start.line
			|| declaration.scope.start.line === current.scope.start.line && declaration.scope.start.column > current.scope.start.column) {
			byName.set(declaration.name, declaration);
		}
	}
	return [...byName.values()];
}

test('equal names in disjoint scopes retain distinct defining declarations', () => {
	const source = `local first, second
do
	local value = 10
	first = function() return value end
end
do
	local value = 20
	second = function() return value end
end
return first(), second()`;
	for (const level of [3] as const) {
		const { metadata, program } = compileLuaSource(source, PATH, level);
		const locals = metadata.lexicalDeclarations.filter(local => local.name === 'value');
		assert.equal(locals.length, 2);
		assert.equal(locals[0].functionId, locals[1].functionId);
		assert.deepEqual(locals.map(local => local.definition.start.line), [3, 7]);
		const slots = metadata.upvalueBindingsByProto.flat();
		assert.equal(slots.length, 2);
		assert.notEqual(slots[0], slots[1]);
		const descriptors = program.protos.flatMap(proto => proto.upvalueDescs);
		assert.equal(descriptors.length, 2);
		assert.equal(descriptors[0].inStack, true);
		assert.deepEqual(descriptors[1], descriptors[0], 'distinct lexical cells can occupy the same frame slot');
		assert.deepEqual(runCompiledLua(source, PATH, level), [valueInteger(10), valueInteger(20)]);
	}
});

test('nested readers and writers share the ultimate defining declaration', () => {
	const source = `local state = 3
local function outer()
	local function write(value) state = value end
	local function read() return state end
	return write, read
end
local write, read = outer()
write(42)
return read()`;
	for (const level of [3] as const) {
		const { metadata, program, entryProtoIndex } = compileLuaSource(source, PATH, level);
		const stateIndex = metadata.lexicalDeclarations.findIndex(local => local.name === 'state');
		const state = metadata.lexicalDeclarations[stateIndex];
		assert.equal(state.functionId, metadata.protoIds[entryProtoIndex]);
		assert.deepEqual(state.definition, { path: PATH, start: { line: 1, column: 7 }, end: { line: 1, column: 11 } });
		const outerIndex = metadata.protoIds.findIndex(id => id.endsWith('/local:outer'));
		const readIndex = metadata.protoIds.findIndex(id => id.endsWith('/local:read'));
		const writeIndex = metadata.protoIds.findIndex(id => id.endsWith('/local:write'));
		for (const index of [outerIndex, readIndex, writeIndex]) {
			assert.notEqual(index, -1);
			assert.deepEqual(metadata.upvalueBindingsByProto[index], [stateIndex]);
		}
		assert.deepEqual(program.protos[outerIndex].upvalueDescs, [{ inStack: true, index: 0, immutable: false }]);
		assert.deepEqual(program.protos[readIndex].upvalueDescs, [{ inStack: false, index: 0, immutable: false }]);
		assert.deepEqual(program.protos[writeIndex].upvalueDescs, [{ inStack: false, index: 0, immutable: false }]);
		assert.deepEqual(runCompiledLua(source, PATH, level), [valueInteger(42)]);
	}
});

test('redeclarations in one scope do not share a captured-local identity', () => {
	const source = `local value = 1
local first = function() return value end
local value = 2
local second = function() return value end
return first(), second()`;
	const { metadata } = compileLuaSource(source, PATH, 3);
	const locals = metadata.lexicalDeclarations.filter(local => local.name === 'value');
	assert.equal(locals.length, 2);
	assert.equal(locals[0].functionId, locals[1].functionId);
	assert.notDeepEqual(locals[0].definition, locals[1].definition);
	assert.deepEqual(runCompiledLua(source, PATH, 3), [valueInteger(1), valueInteger(2)]);
});

test('implicit receivers belong to their defining methods, not the shared self spelling', () => {
	const source = `local first = { value = 11 }
function first:read()
	return function() return self.value end
end
local second = { value = 22 }
function second:read()
	return function() return self.value end
end
return first:read()(), second:read()()`;
	const { metadata } = compileLuaSource(source, PATH, 3);
	const receivers = metadata.lexicalDeclarations.filter(local => local.name === 'self');
	assert.equal(receivers.length, 2);
	assert.notEqual(receivers[0].functionId, receivers[1].functionId);
	assert.notDeepEqual(receivers[0].definition, receivers[1].definition);
	assert.deepEqual(runCompiledLua(source, PATH, 3), [valueInteger(11), valueInteger(22)]);
});

test('locals without nested functions need no shared declaration records', () => {
	const compiled = compileLuaSource('local value = 3\nreturn value', PATH, 3);
	assert.deepEqual(compiled.metadata.lexicalDeclarations, []);
	assert.ok(compiled.metadata.upvalueBindingsByProto.every(bindings => bindings.length === 0));
});

for (const level of [3] as const) test(`O${level}: outer declarations do not depend on physical captures`, () => {
	const source = `local fixed<const> = 17
local unused = 40
local make = function(parameter, ...)
	local mutable = parameter
	local read = function(value, ...) return mutable + value + fixed end
	return read
end
return make(20)(5)`;
	const { metadata, program } = compileLuaSource(source, PATH, level);
	const index = metadata.protoDisplayNames.indexOf('read');
	assert.notEqual(index, -1);
	const outer = outerDeclarations(metadata, index);
	assert.deepEqual(outer.map(declaration => declaration.name).sort(), ['fixed', 'mutable', 'parameter', 'unused']);
	for (const declaration of outer) assert.equal(declaration.isConst, declaration.name === 'fixed');
	assert.deepEqual(metadata.upvalueBindingsByProto[index].map(capture => metadata.lexicalDeclarations[capture]),
		outer.filter(declaration => declaration.name === 'mutable'));
	assert.equal(program.protos[index].upvalueDescs.length, 1);
	assert.deepEqual(runCompiledLua(source, PATH, level), [valueInteger(42)]);
});

for (const level of [3] as const) test(`O${level}: definition scopes select shadowing and recursive declarations before code generation`, () => {
	const source = `local value = 1
local first = function() return 10 end
local value<const> = 2
local second<const> = function() return 20 end
local later = 3
return first(), second()`;
	const { metadata, program } = compileLuaSource(source, PATH, level);
	for (const [name, names, line] of [['first', ['value'], 1], ['second', ['first', 'second', 'value'], 3]] as const) {
		const index = metadata.protoDisplayNames.indexOf(name);
		const declarations = outerDeclarations(metadata, index);
		assert.deepEqual(declarations.map(declaration => declaration.name).sort(), names);
		assert.equal(declarations.find(declaration => declaration.name === 'value')!.definition.start.line, line);
		assert.deepEqual(program.protos[index].upvalueDescs, []);
	}
});

for (const level of [3] as const) test(`O${level}: unused implicit receivers and explicit self shadowing retain distinct source owners`, () => {
	const source = `local object = {}
function object:make()
	local receiver = function() return 1 end
	local self<const> = 2
	local shadowed = function() return 3 end
	return receiver, shadowed
end
return object:make()`;
	const { metadata, program } = compileLuaSource(source, PATH, level);
	for (const [name, kind, line] of [['receiver', LexicalDeclarationKind.Receiver, 2], ['shadowed', LexicalDeclarationKind.Local, 4]] as const) {
		const index = metadata.protoDisplayNames.indexOf(name);
		const declaration = outerDeclarations(metadata, index).find(entry => entry.name === 'self')!;
		assert.equal(declaration.kind, kind);
		assert.equal(declaration.definition.start.line, line);
		assert.equal(declaration.isConst, name === 'shadowed');
		assert.deepEqual(program.protos[index].upvalueDescs, []);
	}
});

for (const level of [3] as const) test(`O${level}: captures retain defining constness, not the kind of the captured value`, () => {
	const source = `local fixed<const> = { answer = 10 }
local mutable = { answer = 20 }
local function outer(parameter)
	return function()
		fixed.answer = fixed.answer + 1
		return fixed, mutable, parameter
	end
end
return outer(5)`;
	const { metadata } = compileLuaSource(source, PATH, level);
	for (const name of ['fixed', 'mutable', 'parameter']) {
		const declarationIndex = metadata.lexicalDeclarations.findIndex(local => local.name === name);
		assert.notEqual(declarationIndex, -1);
		const capture = metadata.lexicalDeclarations[declarationIndex];
		assert.equal(capture.isConst, name === 'fixed');
		const declaration = metadata.localSlotsByProto.flat().find(slot => slot.name === name)!;
		assert.equal(declaration.isConst, capture.isConst);
		assert.deepEqual(declaration.definition, capture.definition);
		assert.equal(metadata.upvalueBindingsByProto.flat().filter(index => index === declarationIndex).length,
			name === 'parameter' ? 1 : 2, 'transitive captures share the defining record');
	}
	assert.deepEqual(runCompiledLua(`${source.replace('return outer(5)', 'local read = outer(5)')}
local first, second, parameter = read()
return first.answer, second.answer, parameter`, PATH, level), [valueInteger(11), valueInteger(20), valueInteger(5)],
		'a const binding does not freeze table members');
});

test('a capture describes writes to its declaration, not writes to a field or another variable with the same name', () => {
	const source = `local function factory(arg)
		local read = function() return arg end
		do local arg = 2; arg = arg + 1 end
		arg.field = 4
		return read
	end
	local x = 1
	local y = 2
	local t = { factory }
	local read = function() return x, y, t end
	local later = function() return function(v) x = v end end
	y = y + 3
	later()(8)
	return read()`;
	const { program, metadata } = compileLuaSource(source, PATH, 3);
	const direct = new Map<string, boolean[]>();
	program.protos.forEach((proto, index) => {
		proto.upvalueDescs.forEach((capture, slot) => {
			if (!capture.inStack) return;
			const name = metadata.lexicalDeclarations[metadata.upvalueBindingsByProto[index][slot]].name;
			direct.set(name, [...(direct.get(name) ?? []), capture.immutable]);
		});
	});
	assert.deepEqual(direct.get('arg'), [true]);
	assert.deepEqual(direct.get('t'), [true]);
	assert.ok(direct.get('x')!.length >= 1 && direct.get('x')!.every(proof => !proof));
	assert.deepEqual(direct.get('y'), [false]);
	assert.deepEqual(runCompiledLua(source, PATH, 3).slice(0, 2), [valueInteger(8), valueInteger(5)]);
});

test('functions assigned directly after `local` capture nothing, as `local function` does', () => {
	const source = `local is_even, is_odd
is_even = function(n) if n == 0 then return true end return is_odd(n - 1) end
function is_odd(n) if n == 0 then return false end return is_even(n - 1) end
local fact
fact = function(n) if n <= 1 then return 1 end return n * fact(n - 1) end
return is_even(10), is_odd(7), fact(5)`;
	const mutable = `local count = 0
local tick, tock
tick = function(n) count = count + 1 if n > 0 then return tock(n - 1) end return count end
tock = function(n) return tick(n) end
return tick(3)`;
	for (const level of [0, 3] as const) {
		const { program } = compileLuaSource(source, PATH, level);
		assert.ok(program.protos.every(proto => proto.upvalueDescs.length === 0), `O${level}`);
		assert.deepEqual(runCompiledLua(source, PATH, level), [valueBool(true), valueBool(true), valueInteger(120)]);
		assert.deepEqual(runCompiledLua(mutable, PATH, level), [valueInteger(4)]);
	}
});
