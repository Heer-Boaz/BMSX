import assert from 'node:assert/strict';
import test from 'node:test';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { CallOperation, ReturnSource, encodeFixedValueCount } from '../../toolchain/ts/lua/compiler/ir_opcode';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';
import { computeMaxRegister } from '../../toolchain/ts/lua/compiler/optimizer/instructions';
import { collectInstructionDefs, collectInstructionUses } from '../../toolchain/ts/lua/compiler/optimizer/liveness';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { compileLuaSource, runGuestToHalt } from '../helpers/cpu_test_harness';
import { disassembleTestBlua32Functions } from '../helpers/blua32';

test('CALL liveness kills its complete scratch suffix independently of result arity', () => {
	for (const resultOperand of [0, 1, 2, 4]) {
		const call: Instruction = { op: CallOperation.Call, a: 3, b: encodeFixedValueCount(2), c: resultOperand,
			format: 'ABC', rkMask: 0, target: null };
		assert.deepEqual(collectInstructionUses(call, 8, () => []), [3, 4, 5]);
		assert.deepEqual(collectInstructionDefs(call, 8), [3, 4, 5, 6, 7, 8]);
	}
});

test('zero, fixed and open result operands have distinct compiler register effects', () => {
	for (const [operand, registers] of [[1, []], [2, [3]], [4, [3, 4, 5]], [0, [3, 4, 5, 6]]] as const) {
		const instruction: Instruction = { op: CallOperation.Return, a: 3, b: operand, c: 0,
			format: 'ABC', rkMask: 0, target: null };
		assert.deepEqual(collectInstructionUses(instruction, 6, () => []), registers);
		instruction.op = CallOperation.Varargs;
		assert.deepEqual(collectInstructionDefs(instruction, 6), registers);
	}
	assert.equal(computeMaxRegister([{ op: CallOperation.Call, a: 3, b: 3, c: 5,
		format: 'ABC', rkMask: 0, target: null }]), 6);
});

test('argument suffix RET reads a scalar index, not a local register window', () => {
	for (const operand of [0, 1, 5]) {
		const instruction: Instruction = { op: CallOperation.Return, a: 3, b: operand, c: ReturnSource.ExtraArguments,
			format: 'ABC', rkMask: 0, target: null };
		assert.deepEqual(collectInstructionUses(instruction, 9, () => []), [3]);
		assert.equal(computeMaxRegister([instruction]), 3);
	}
});

for (const optLevel of [0, 3] as const) test(`argument intrinsics observe the guest call and return its original suffix (O${optLevel})`, () => {
	const source = `
bss observed: word
local function fixed_count(a)
	return blua32.argument_count()
end
local function count(a, ...)
	return blua32.argument_count()
end
local function suffix(start, ...)
	return blua32.argument_suffix(start)
end
local function missing(a,b,...)
	local x,y = ...
	return x == nil and y == nil
end
local function forward(...)
	return blua32.argument_suffix(1)
end
local raw = blua32.float_from_bits(0xffa12345)
local a,b,c,d,e,f,g = fixed_count(9, 7), count(), count(nil, nil, 5), suffix(1, 10, 20, nil, 30, raw)
if a == 2 and b == 0 and c == 3 and d == 20 and e == nil and f == 30 and blua32.float_bits(g) == 0xffa12345 and missing(7) and forward(9, 11) == 11 then *observed = 1 end
`;
	const path = 'argument-intrinsics.lua';
	const image = linkManagedTestSystem(source, optLevel, [], [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	runGuestToHalt(cpu, 500_000);
	const result = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	assert.equal(memory.readMappedWord(image.layout.header.bssAddress + result.offset), 1);
});

test('BIOS maps a numeric hardware trap to the protected call diagnostic', () => {
	const path = 'protected_operand';
	const image = linkManagedTestSystem(`
bss observed: word
local entries<const> = require('bmsx/startup')
local protect<const> = blua32.code_function(entries.protected_call)
local function divide(a, b) return a // b end
local ok, message = protect(divide, 37, 0)
if ok == false and message == 'Invalid argument.' then *observed = 1 end
`, 3, [], [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	runGuestToHalt(cpu, 1_000_000);
	const observed = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	assert.equal(memory.readMappedWord(image.layout.header.bssAddress + observed.offset), 1);
});

test('argument tuple is terminal and cannot become a hidden temporary', () => {
	assert.throws(() => compileLuaSource('return 1, blua32.argument_suffix(0)'), /sole expression of a return/);
	assert.throws(() => compileLuaSource('return (blua32.argument_suffix(0))'), /sole expression of a return/);
	assert.throws(() => compileLuaSource('return blua32.argument_suffix()'), /argument_suffix expects 1 argument/);
	assert.throws(() => compileLuaSource('return blua32.argument_suffix(0, 1)'), /argument_suffix expects 1 argument/);
	assert.throws(() => compileLuaSource('return blua32.argument_count(0)'), /argument_count expects 0 arguments/);
});

test('SVC reads its operand without defining a result register', () => {
	const svc: Instruction = { op: OpCode.SVC, a: 27, b: 0, c: 0, format: 'ABC', rkMask: 0, target: null };
	assert.equal(computeMaxRegister([svc]), 27);
	assert.deepEqual(collectInstructionUses(svc, 32, () => []), [27]);
	assert.deepEqual(collectInstructionDefs(svc, 32), []);
});

for (const optLevel of [0, 3] as const) test(`SVC preserves its operand and successor (O${optLevel})`, () => {
	const image = linkManagedTestSystem('blua32.svc(37); return 40', optLevel, [], [], 'svc.lua');
	const entry = image.symbols.metadata.functionIds.indexOf('module:svc.lua/entry');
	const listing = disassembleTestBlua32Functions({ image: image.layout, symbols: image.symbols }, [image.symbols.functionAddresses[entry]]);
	assert.match(listing, /KSMI r(\d+), 37[\s\S]*SVC r\1[\s\S]*KSMI r(\d+), 40/);
	assert.throws(() => compileLuaSource('return blua32.svc(37)'), /svc is a statement-only/);
	assert.throws(() => compileLuaSource('blua32.svc()'), /svc expects (?:one|1) argument/);
	assert.throws(() => compileLuaSource('blua32.svc(1, 2)'), /svc expects (?:one|1) argument/);
});

test('an authored exception branch can emit RFE without returning a Lua value', () => {
	const image = linkManagedTestSystem('blua32.rfe(); return 37', 3, [], [], 'rfe.lua');
	const entry = image.symbols.metadata.functionIds.indexOf('module:rfe.lua/entry');
	const listing = disassembleTestBlua32Functions({ image: image.layout, symbols: image.symbols }, [image.symbols.functionAddresses[entry]]);
	assert.match(listing, /\bRFE\b/);
	assert.doesNotMatch(listing, /KSMI r\d+, 37/);
	assert.throws(() => compileLuaSource('return blua32.rfe()'), /rfe is a statement-only/);
	assert.throws(() => compileLuaSource('blua32.rfe(1)'), /rfe expects 0 arguments/);
});

test('a method call evaluates its receiver once and passes it before the explicit argument', () => {
	const path = 'method.lua';
	const image = linkManagedTestSystem(`
bss observed: word
local count = 0
local object = { bias = 7, add = function(self, n) return self.bias + n end }
local function receiver() count = count + 1; return object end
local result = receiver():add(11)
if count == 1 then *observed = result end
`, 3, [], [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	runGuestToHalt(cpu, 500_000);
	const result = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	assert.equal(memory.readMappedWord(image.layout.header.bssAddress + result.offset), 18);
});

for (const optLevel of [3] as const) test(`empty return, fallthrough and discarded calls use the zero-value contract (O${optLevel})`, () => {
	const source = `
bss observed: word
local function empty() return end
local function implicit() end
local function nilvalue() return nil end
local function pack(...) return ... end
empty()
implicit()
local uninitialized
local function inspect(a,b,c,d, ...)
 if blua32.argument_count() == 4 and a == nil and b == nil and c == nil and d == nil then *observed = 1 end
end
inspect(uninitialized, pack(empty()), pack(implicit()), pack(nilvalue()))
`;
	const path = 'zero-value-results.lua';
	const image = linkManagedTestSystem(source, optLevel, [], [], path);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	runGuestToHalt(cpu, 500_000);
	const observed = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	assert.equal(memory.readMappedWord(image.layout.header.bssAddress + observed.offset), 1);
});
