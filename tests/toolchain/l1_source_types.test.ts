import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildLuaSemanticWorkspaceSnapshot } from '../../toolchain/ts/lua/semantic/model';
import { SourceTypes } from '../../toolchain/ts/lua/static/source_types';
import { LuaSyntaxKind as S } from '../../toolchain/ts/lua/syntax/ast';
import { Blua32Effect as E } from '../../machine/ts/spec/blua32/type_format';
import { RecordTypeKind as K } from '../../toolchain/ts/lua/compiler/record_types';

function check(source: string) {
	const path = 'l1.lua';
	const snapshot = buildLuaSemanticWorkspaceSnapshot([{ path, source }], new Map([[path, new Map()]]));
	const file = snapshot.getFileData(path)!;
	if (file.syntaxError !== null) throw file.syntaxError;
	const types = new SourceTypes(snapshot);
	types.validate();
	return { types, file };
}

test('L1 function boundaries require exact types, tuples and effects', () => {
	assert.throws(() => check('local f = function(x) return x end'), /Parameter/);
	assert.throws(() => check('local f = function(x:i32) return x end'), /result tuple/);
	assert.throws(() => check('local f = function(x:i32):i32 return x end'), /effects/);
	check('local function fact(x:i32):i32 effects() if x <= 1 then return 1 end return x * fact(x - 1) end');
});

test('L1 local lambdas receive the complete declared callable context', () => {
	const { types, file } = check('local f: fn(i32):i32 effects() = function(x) return x + 1 end local n = f(2)');
	const signature = types.signature(file.functionValueFlows[0].expression);
	assert.deepEqual(signature.parameters, [{ kind: K.I32, name: '' }]);
	assert.equal(signature.effects, 0);
});

test('L1 fixed calls and results reject padding and truncation', () => {
	assert.throws(() => check('local f = function(x:i32):i32 effects() return x end local n=f()'), /Expected 1 value/);
	assert.throws(() => check('local f = function():() effects() return 1 end'), /Expected 0 value/);
	assert.throws(() => check('local f = function():i32 effects() end'), /every completing path/);
});

test('L1 dynamic representation is selected by the consuming typed context', () => {
	const { types, file } = check('local v:value = 42 local x:i32 = v');
	const first = file.chunk.body.get(0), second = file.chunk.body.get(1);
	if (first.kind !== S.LocalAssignmentStatement || second.kind !== S.LocalAssignmentStatement) throw new Error('Expected declarations');
	assert.equal(types.expression(file.file, first.values[0]).kind, K.I32);
	assert.equal(types.conversions(first.values[0])![0]!.kind, 'box');
	assert.equal(types.conversions(second.values[0])![0]!.kind, 'unbox');
	assert.equal(types.conversions(second.values[0])![0]!.target.kind, K.I32);
	assert.throws(() => check('local n=1 n="x"'), /Cannot join/);
});

test('L1 callable effects substitute only by subset and bodies keep their promise', () => {
	check('local f: fn(i32):i32 effects(trap) = function(x:i32):i32 effects() return x end');
	assert.throws(() => check('local f: fn(i32):i32 effects() = function(x:i32):i32 effects(trap) return x end'), /exceed/);
	assert.throws(() => check('local f=function(x:i32):i32 effects() return 10 // x end'), /undeclared effects: trap/);
});

test('L1 exact integer spelling rejects implicit float rounding and hex wrapping', () => {
	check('local lo = -2147483648 local hi:u32 = 4294967295 local bits:word=0xffffffff');
	assert.throws(() => check('local n=2147483648'), /outside i32 range/);
	assert.throws(() => check('local n=0xffffffff'), /outside i32 range/);
});

test('L1 truthiness and operand selectors preserve concrete source types', () => {
	const { types, file } = check('local zero:u32=0 if zero then local n=1 end local result = zero or 2');
	const statement = file.chunk.body.get(2);
	if (statement.kind !== S.LocalAssignmentStatement) throw new Error('Expected declaration');
	assert.equal(types.expression(file.file, statement.values[0]).kind, K.U32);
});

test('L1 environments contain typed copied captures and explicit mutable cells', () => {
	const { types, file } = check('local immutable=4 local mutable=2 local f=function():i32 effects(read_heap) return immutable + mutable end mutable=3');
	const environment = types.environment(file.functionValueFlows[0].expression);
	assert.deepEqual(environment.captures.map(capture => [capture.name, capture.mutable, capture.offset]), [['immutable',false,8],['mutable',true,12]]);
	assert.equal(environment.captures[0].type.kind, K.I32);
	assert.equal(types.layout(environment.captures[1].type).descriptorKind, 4);
	assert.equal(types.ownTypes().find(type => type.name === environment.name)!.descriptorKind, 3);
});

test('L1 allocation effect expands before metadata publication', () => {
	const { types, file } = check('local f=function():table effects(alloc) return {} end');
	assert.equal(types.signature(file.functionValueFlows[0].expression).effects, E.Alloc | E.ReadHeap | E.WriteHeap | E.Gc | E.Suspend | E.Trap);
});
