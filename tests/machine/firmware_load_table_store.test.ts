import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import assert from 'node:assert/strict';
import test from 'node:test';

import { valueBool, valueFloat, valueInteger, valueNil } from '../../machine/ts/machine/cpu/value';
import { CLOSURE_PROTOTYPE_ADDRESS } from '../../toolchain/ts/firmware/stock_closure';
import { BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET } from '../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { encodeFixedValueCount } from '../../toolchain/ts/lua/compiler/ir_opcode';
import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import { createCartlibCaseRom, createCartlibProgramHarness } from '../helpers/cartlib_cpu';
import { materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';
import { asClosure } from '../helpers/native_heap/gc_heap';
import { nativeHeapReference } from '../helpers/native_heap/reference';

const rom = createCartlibCaseRom('', { optLevel: 3 });

const direct = rom.add(`
local chunk<const> = assert(load([=[
  local t = { 11, name = 22, [3] = 33 }
  t.name = 9
  t[4] = 5
  t[1] = nil
  return t
]=]))
local t = chunk()
return chunk, t.name, t[4], t[1], t[3]
`);

test('load emits ordinary firmware table stores for constructor fields and assignment', () => {
	const cpu = rom.run(direct);
	const [fn, ...results] = materializeCpuCompletionValues(cpu);
	assert.deepEqual(results, [valueInteger(9), valueInteger(5), valueNil(), valueInteger(33)]);

	const { memory } = cpu;
	const closure = asClosure(fn, nativeHeapReference(cpu).gc);
	const prototype = memory.readRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS);
	const start = memory.readRamRecordWord(prototype + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
	const end = start + memory.readRamRecordWord(prototype + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET);
	const instructions = [];
	for (let pc = start; pc < end;) {
		const insn = decodeBlua32InstructionAtPc(memory.ramData(), RAM_BASE, pc);
		instructions.push(insn);
		pc = insn.pc + INSTRUCTION_BYTES;
	}
	assert.ok(instructions.some((row, i) => row.op === OpCode.STORE_MEM && row.c === MemoryAccessKind.Word
		&& instructions[i + 1]?.op === OpCode.EQ && instructions[i + 2]?.op === OpCode.STORE_MEM
		&& instructions[i + 2].c === MemoryAccessKind.U8 && instructions[i + 2].a === row.a),
		'a literal nil publishes both array lanes from the same zero register');
	const literal = instructions.findIndex(row => row.op === OpCode.KSMI && row.sbx === 9);
	const fieldHit = instructions.slice(literal + 1).find(row => row.op === OpCode.STORE_MEM && row.c === MemoryAccessKind.Word);
	assert.ok(literal >= 0 && fieldHit);
	assert.equal(fieldHit.a, instructions[literal].a, 'the integer field hit stores the original RHS register directly');
	assert.ok(!instructions.some(({ op, disp }) => op === OpCode.LOAD_MEM_D && disp === 0),
		'a literal numeric RHS cannot create a GC edge; no receiver-color load in this chunk');
	assert.equal(instructions.filter(({ op, sbx }) => op === OpCode.KSMI && sbx === -1).length, 2,
		'only the two non-prefix constructor fields supply the no-metatable assignment hint');
	assert.equal(instructions.filter(({ op, b, c }) => op === OpCode.CALL && b === encodeFixedValueCount(3) && c === encodeFixedValueCount(0)).length, 3, 'only assignments can invoke __newindex');
	assert.ok(!instructions.some(({ op }) => op === OpCode.SETT || op === OpCode.SETI || op === OpCode.SETFIELD || op === OpCode.SVC));
});

const scalarTags = rom.add(`
local chunk = assert(load([=[
  local t = {7, name = 1}
  t.name = false
  t[1] = true
  local a = t.name
  local b = t[1]
  t[1] = -1.5
  t.name = 1.5
  return a, b, t[1], t.name
]=]))
return chunk()
`);

test('loaded array and hash hits preserve literal Boolean tags and Float payloads', () => {
	assert.deepEqual(materializeCpuCompletionValues(rom.run(scalarTags)), [valueBool(false), valueBool(true), valueFloat(-1.5), valueFloat(1.5)]);
});

const forwarded = rom.add(`
local seen = 0
local count = 0
local payload<const> = {}
local replacement<const> = {}
local resolved<const> = {}
local original<const> = setmetatable({}, { __newindex = resolved })
setmetatable(resolved, { __newindex = function(receiver, key, value)
  assert(receiver == resolved and key == 2 and math.type(key) == 'float' and value == payload)
  count = count + 1
  return false, 99
end })
local env<const> = {
  original = original, replacement = replacement, payload = payload,
  mark = function(digit, value) seen = 10 * seen + digit; return value end,
}
setmetatable(env, { __newindex = function(receiver, key, value)
  assert(receiver == env and key == 'created' and value == payload)
  count = count + 10
end })
local chunk<const> = assert(load([=[
  local receiver = original
  local key = 2.0
  local index = function() return mark(1, key) end
  local update = function()
    receiver = replacement
    key = 9
    return mark(2, payload)
  end
  receiver[index()] = update()
  receiver[4] = 13
  original[2.0] = payload
  created = payload
  return replacement[4], original[2], created
]=], '=table-metatable', 't', env))
local status, value, unseen, absent = pcall(chunk)
return status, value, unseen, absent, seen, count
`);

test('loaded assignment samples the lvalue before the RHS and forwards the original tagged key to the resolved method', () => {
	const cpu = rom.run(forwarded);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [
		valueBool(true), valueInteger(13), valueNil(), valueNil(), valueInteger(12), valueInteger(12),
	]);
});

test('ordinary table stores leave loaded lexical values and open vararg returns intact', () => {
	const { cpu } = createCartlibProgramHarness(`
local make<const> = assert(load([=[
  return function(t, ...)
    t[1] = (...)
    t[2] = 8
    return t[1], t[2], ...
  end
]=]))
local values<const> = table.pack(pcall(make(), { 7 }, nil, false, 9, nil))
assert(values.n == 7 and values[1] == true and values[2] == nil and values[3] == 8)
assert(values[4] == nil and values[5] == false and values[6] == 9 and values[7] == nil)
local first<const> = assert(load('return function(...) local v = ...; return v end'))()
assert(first() == nil and first(false, 9) == false and first(37) == 37)
vararg_verified = 1
`);
	runGuestToHalt(cpu, 20_000_000);
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.find('vararg_verified')!), valueInteger(1));
});

const publication = rom.add(`
local chunk<const> = assert(load([=[
  local old = {}
  local t = old
  local observe = function() return t end
  t = { before = observe(), after = observe() }
  return t.before == old, t.after == old, t == old
]=]))
return chunk()
`);

test('a captured destination still names its old table throughout loaded constructor field evaluation', () => {
	const cpu = rom.run(publication);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueBool(true), valueBool(true), valueBool(false)]);
});

const redirected = rom.add(`
local write = assert(load('return function(t,v) t[-255] = v end'))()
local calls = 0
local target = setmetatable({[-255]=9}, {__newindex=function() calls=calls+1 end})
local source = setmetatable({}, {__newindex=target})
write(source,17)
return calls, rawget(source,-255), rawget(target,-255)
`);

test('loaded insertion discards the first receiver’s absence proof at __newindex redirection', () => {
	assert.deepEqual(materializeCpuCompletionValues(rom.run(redirected)), [valueInteger(0), valueNil(), valueInteger(17)]);
});

const retained = rom.add(`
local write = assert(load('return function(t,v) t.name=v end'))()
local t = {name=12}
write(t,nil)
local calls = 0
setmetatable(t, {__newindex=function(receiver,key,value)
  assert(receiver == t and key == 'name' and value == false)
  calls = calls + 1
end})
write(t,false)
setmetatable(t,nil)
write(t,19)
return calls,t.name
`);

test('a loaded field store deletes the mapping and honors __newindex on the next write', () => {
	assert.deepEqual(materializeCpuCompletionValues(rom.run(retained)), [valueInteger(1), valueInteger(19)]);
});

const mixedKeys = rom.add(`
local write = assert(load('return function(t,k,v) t[k]=v end'))()
local t = {3, edge=7}
write(t,1.0,11)
write(t,false,22)
write(t,'edge',false)
write(t,'edge',nil)
return t[1],t[false],t.edge,#t
`);

test('one loaded store preserves integral Float aliases, Boolean keys, and dynamic String deletion', () => {
	assert.deepEqual(materializeCpuCompletionValues(rom.run(mixedKeys)), [valueInteger(11), valueInteger(22), valueNil(), valueInteger(1)]);
});
