import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LuaLexer } from '../../toolchain/ts/lua/syntax/lexer';
import { LuaParser } from '../../toolchain/ts/lua/syntax/parser';
import { LuaSyntaxKind as S } from '../../toolchain/ts/lua/syntax/ast';

function parse(source: string) {
	return new LuaParser(new LuaLexer(source, 'l1.lua').scanTokens(), 'l1.lua', source).parseChunk();
}

test('L1 stores full callable context and authored function effects separately', () => {
	const source = 'local f: fn(i32): (i32, bool) effects(read_heap) = function(x) return x, true end';
	const statement = parse(source).body.get(0)!;
	assert.equal(statement.kind, S.LocalAssignmentStatement);
	if (statement.kind !== S.LocalAssignmentStatement) return;
	const signature = statement.names[0].typeRef!.callable!;
	assert.deepEqual(signature.parameters.map(type => type.name), ['i32']);
	assert.deepEqual(signature.results.map(type => type.name), ['i32', 'bool']);
	assert.deepEqual(signature.effects.names, ['read_heap']);
	const fn = statement.values[0];
	assert.equal(fn.kind, S.FunctionExpression);
	if (fn.kind === S.FunctionExpression) assert.equal(fn.effects, undefined);
});

test('L1 explicit dynamic tuples retain a fixed prefix and an open Value suffix', () => {
	const statement = parse('local f = function(a:i32, ...:value): (bool, value...) effects(trap) return true, ... end').body.get(0)!;
	assert.equal(statement.kind, S.LocalAssignmentStatement);
	if (statement.kind !== S.LocalAssignmentStatement) return;
	const fn = statement.values[0];
	assert.equal(fn.kind, S.FunctionExpression);
	if (fn.kind !== S.FunctionExpression) return;
	assert.equal(fn.varargType!.name, 'value');
	assert.equal(fn.openResults, true);
	assert.deepEqual(fn.resultTypes!.map(type => type.name), ['bool']);
	assert.deepEqual(fn.effects!.names, ['trap']);
});

test('L1 nullable callback and nested callback results retain concrete signatures', () => {
	const statement = parse('local f: fn(fn(i32): () effects()): fn(): i32 effects() effects()? = nil').body.get(0)!;
	if (statement.kind !== S.LocalAssignmentStatement) throw new Error('Expected declaration');
	const type = statement.names[0].typeRef!;
	assert.equal(type.nullable, true);
	assert.equal(type.callable!.parameters[0].callable!.results.length, 0);
	assert.equal(type.callable!.results[0].callable!.results[0].name, 'i32');
});

test('L1 unsafe module and block scopes preserve independent declarations', () => {
	const chunk = parse('module<const, unsafe> unsafe do local p:word = word(0) end');
	assert.equal(chunk.constModule, true);
	assert.equal(chunk.unsafeModule, true);
	const block = chunk.body.get(0)!;
	assert.equal(block.kind, S.DoStatement);
	if (block.kind === S.DoStatement) assert.equal(block.unsafe, true);
});

test('L1 raw ABI retains exact lanes, type bindings, domain and continuation', () => {
	const statement = parse('local irq = function(x:word): () effects(mmio, unsafe) abi(domain=system, entry=irq, inputs=(lane0:word), outputs=(), clobbers=(lane0,lane5), continuation=rfe) end').body.get(0)!;
	if (statement.kind !== S.LocalAssignmentStatement || statement.values[0].kind !== S.FunctionExpression) throw new Error('Expected function');
	const abi = statement.values[0].abi!;
	assert.equal(abi.domain, 'system');
	assert.equal(abi.entry, 'irq');
	assert.deepEqual(abi.inputs.map(input => [input.lane, input.type.name]), [[0, 'word']]);
	assert.deepEqual(abi.clobbers, [0, 5]);
	assert.equal(abi.continuation, 'rfe');
});

test('L1 rejects incomplete ABI and non-Value open result contracts', () => {
	assert.throws(() => parse('local f = function(): () effects() abi(domain=system) end'), /requires domain/);
	assert.throws(() => parse('local f = function(): i32... effects() end'), /Only value/);
	assert.throws(() => parse('local f: fn(): i32 = nil'), /effects/);
	assert.throws(() => parse('module<const, entry>'), /exactly one/);
});
