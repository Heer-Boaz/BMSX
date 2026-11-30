import { asClosure } from '../helpers/native_heap/gc_heap';
import { nativeHeapReference } from '../helpers/native_heap/reference';
import assert from 'node:assert/strict';
import test from 'node:test';
import { valueBool, valueFloatBits, valueInteger, valueNil, valuePayload, type Value } from '../../machine/ts/machine/cpu/value';
import { CLOSURE_PROTOTYPE_ADDRESS } from '../../toolchain/ts/firmware/stock_closure';
import { StockThreadField } from '../../toolchain/ts/firmware/stock_thread';
import { BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET } from '../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES, RegisterJumpMode, instructionOpcode } from '../../machine/ts/spec/blua32/instruction_format';
import { GuestCallRegister } from '../../toolchain/ts/lua/compiler/call_abi';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { GlobalBankField, GLOBAL_BANK_OFFSET } from '../../machine/ts/spec/blua32/execution_domain';
import { CPU_FIXED_STACK_BASE, RAM_BASE, RAM_RECORD_WORD_MASK } from '../../machine/ts/spec/bmsx/memory_map';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import { createCartlibCaseRom, createCartlibProgramHarness, readCartlibCaseResults } from '../helpers/cartlib_cpu';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { HEAP_LOGICAL_OCCUPIED_OFFSET } from '../helpers/firmware_heap_layout';

// The shared ROM boot admits every case closure before its first guest call.
const firmwareCycleLimit = 10_000_000;

const cases: { source: string; values: Value[] }[] = [
	{ source: 'return', values: [] },
	{ source: '', values: [] },
	{ source: 'return nil', values: [valueNil()] },
	{ source: 'local uninitialized; return uninitialized', values: [valueNil()] },
	{ source: 'return tuple()', values: [valueInteger(7), valueNil(), valueBool(false), valueInteger(9), valueNil()] },
	{ source: 'return 1, nil, tuple()', values: [valueInteger(1), valueNil(), valueInteger(7), valueNil(), valueBool(false), valueInteger(9), valueNil()] },
	{ source: 'return tuple(), 0', values: [valueInteger(7), valueInteger(0)] },
	{ source: 'return (tuple())', values: [valueInteger(7)] },
	{ source: 'return 1, ((tuple()))', values: [valueInteger(1), valueInteger(7)] },
	{ source: 'return (tuple)()', values: [valueInteger(7), valueNil(), valueBool(false), valueInteger(9), valueNil()] },
	{ source: 'return (function() return tuple end)()()', values: [valueInteger(7), valueNil(), valueBool(false), valueInteger(9), valueNil()] },
	{ source: 'return spread(1, tuple())', values: [valueInteger(1), valueInteger(7), valueNil(), valueBool(false), valueInteger(9), valueNil()] },
	{ source: 'return spread(tuple(), 2)', values: [valueInteger(7), valueInteger(2)] },
	{ source: 'return spread(1, (tuple()))', values: [valueInteger(1), valueInteger(7)] },
	{ source: 'return receiver:spread(1, tuple())', values: [valueInteger(40), valueInteger(1), valueInteger(7), valueNil(), valueBool(false), valueInteger(9), valueNil()] },
	{ source: 'return true and tuple()', values: [valueInteger(7)] },
	{ source: 'local x = tuple(); x = tuple(); return x, tuple()', values: [valueInteger(7), valueInteger(7), valueNil(), valueBool(false), valueInteger(9), valueNil()] },
	{ source: 'return select(2, 7)', values: [] },
	{ source: 'return 1, select(2, 7)', values: [valueInteger(1)] },
	{ source: 'return spread(1, select(2, 7))', values: [valueInteger(1)] },
	{ source: 'return (select(2, 7))', values: [valueNil()] },
	{ source: 'local arity = function(first) return blua32.argument_count() end; local suffix = function(start, ...) return blua32.argument_suffix(start) end; return arity(nil, 7), suffix(1, 12, nil, 99)',
		values: [valueInteger(2), valueNil(), valueInteger(99)] },
	{ source: `local source = 'return function(skip, ...) return blua32.argument_suffix(skip) end'
local resident = assert(load(source))()
local authored = function(skip, ...) return blua32.argument_suffix(skip) end
return select('#', authored(-1, 10)), select('#', resident(-1, 10)),
 select('#', authored(1, 10)), select('#', resident(1, 10)), resident(1, 10, nil, false)`,
		values: [valueInteger(0), valueInteger(0), valueInteger(0), valueInteger(0), valueNil(), valueBool(false)] },
	{ source: 'return (function(...) return (...), spread(8, ...) end)(nil, 7, false)',
		values: [valueNil(), valueInteger(8), valueNil(), valueInteger(7), valueBool(false)] },
	{ source: 'return pcall(tuple)', values: [valueBool(true), valueInteger(7), valueNil(), valueBool(false), valueInteger(9), valueNil()] },
	{ source: 'local t = table.pack(mark(1), spread(mark(2), mark(3))); return trace, t.n, t[1], t[2], t[3], t[4]', values: [valueInteger(123), valueInteger(4), valueInteger(1), valueInteger(2), valueInteger(3), valueInteger(-3)] },
	{ source: 'return 999, wide()', values: [valueInteger(999), ...Array.from({ length: 260 }, (_, index) => valueInteger(index))] },
];

const callResultRom = createCartlibCaseRom(`
bss binary64_probe: u32[8]
local decode_binary<const> = require('string/float/decode')
tuple = function(...) return 7, nil, false, 9, nil end
spread = function(...) return ... end
receiver = { value = 40, spread = function(self, ...) return self.value, ... end }
trace = 0
mark = function(value, ...) trace = trace * 10 + value; return value, -value end
wide = function(...) return ${Array.from({ length: 260 }, (_, index) => index).join(',')} end
`, { optLevel: 3 });

for (const { source, values } of cases) {
	const index = callResultRom.add(`return pcall(assert(load(${JSON.stringify(source)})))`);
	test(`firmware O3 call results: ${source}`, () => {
		const cpu = callResultRom.run(index, firmwareCycleLimit);
		assert.deepEqual(readCartlibCaseResults(cpu), [valueBool(true), ...values]);
	});
}

const raisedValues = callResultRom.add(`
local object<const> = { 42 }
local ok_object<const>, caught<const> = pcall(error, object)
local ok_false<const>, boolean<const> = pcall(error, false)
local ok_float<const>, binary32<const> = pcall(error, -0.0)
return ok_object, caught == object, ok_false, boolean, ok_float, blua32.payload(binary32)
`);

test('explicit fault SVC preserves the software payload and tag through pcall', () => {
	const cpu = callResultRom.run(raisedValues, firmwareCycleLimit);
	assert.deepEqual(readCartlibCaseResults(cpu), [
		valueBool(false), valueBool(true), valueBool(false), valueBool(false), valueBool(false), valueInteger(0x80000000),
	]);
});

const nestedProtection = callResultRom.add(`
local ok, result = pcall(function()
	local inner, value = pcall(function() return 42 end)
	if inner then error(value) end
end)
return ok, result
`);

test('a successful inner protected call restores the outer fault scope', () => {
	assert.deepEqual(readCartlibCaseResults(callResultRom.run(nestedProtection, firmwareCycleLimit)),
		[valueBool(false), valueInteger(42)]);
});

const yieldedValues = callResultRom.add(`
local worker<const> = coroutine.create(function()
	local incoming<const>, absent<const> = coroutine.yield(13, nil, 15)
	return incoming, absent, false
end)
local missing, missing_error = pcall(coroutine.resume)
local invalid, invalid_error = pcall(coroutine.resume, 42)
local started<const>, first<const>, hole<const>, last<const> = coroutine.resume(worker)
local finished<const>, reply<const>, empty<const>, flag<const> = coroutine.resume(worker, 42, nil)
return started, first, hole, last, finished, reply, empty, flag,
	not missing and missing_error == "Invalid argument.", not invalid and invalid_error == "Invalid argument."
`);

test('coroutine transfers publish tuple headers without losing holes or false values', () => {
	const cpu = callResultRom.run(yieldedValues, firmwareCycleLimit);
	assert.deepEqual(readCartlibCaseResults(cpu), [
		valueBool(true), valueInteger(13), valueNil(), valueInteger(15),
		valueBool(true), valueInteger(42), valueNil(), valueBool(false), valueBool(true), valueBool(true),
	]);
});

const callableRoot = callResultRom.add(`
local invoke<const> = assert(load('return function(factory, ...) return (factory())(...) end'))()
local factory<const> = function()
	local captured = nil
	local set_and_read = function(value) captured = value; return captured end
	local subject = { 37 }
	assert(set_and_read(subject) == subject)
	return function(...)
		coroutine.yield(...)
		return captured[1]
	end
end
local thread = coroutine.create(function() return invoke(factory, 11, nil, 13) end)
local ok, first, hole, last = coroutine.resume(thread)
collectgarbage('collect')
local resumed, value = coroutine.resume(thread)
return ok, first, hole, last, resumed, value
`);

test('an open indirect call retains its callable and captures across coroutine suspension and GC', () => {
	assert.deepEqual(readCartlibCaseResults(callResultRom.run(callableRoot, firmwareCycleLimit)),
		[valueBool(true), valueInteger(11), valueNil(), valueInteger(13), valueBool(true), valueInteger(37)]);
});

const pairTruth = callResultRom.add(`
local function register_field(value)
	local subject = { value = value }
	if subject.value then return true end
	return false
end
local subject = { value = true }
if not subject.value then return false end
return register_field(0), register_field(false)
`);

test('AOT truth tests read the software tag even for scalar-replaced table fields', () => {
	assert.deepEqual(readCartlibCaseResults(callResultRom.run(pairTruth, firmwareCycleLimit)), [valueBool(true), valueBool(false)]);
});

const captureTruth = callResultRom.add(`
local function factory(value)
	local check = function()
		if value then return true end
		return false
	end
	assert(check())
	value = false
	return check
end
local loaded = assert(load([=[
	return function(value)
		local check = function()
			if value then return true end
			return false
		end
		assert(check())
		value = false
		return check
	end
]=]))()
local aot_check, loaded_check = factory(0), loaded(0)
local negated = assert(load([=[
	local subject = { zero = 0, disabled = false }
	return not subject.zero, not subject.disabled, not (subject.zero and subject.enabled)
]=]))
return aot_check(), loaded_check(), negated()
`);

test('AOT and loaded truth tests read the software tags of open and closed captures', () => {
	assert.deepEqual(readCartlibCaseResults(callResultRom.run(captureTruth, firmwareCycleLimit)),
		[false, false, false, true, true].map(valueBool));
});

const division = callResultRom.add(`
local divide = function(left, right) return left / right end
local compound = function(left, right) left /= right; return left end
local function is_nan(value) return value ~= value end
local floor = function(left, right) return left // right end
local remainder = function(left, right) left %= right; return left end
local power = function(left, right) left ^= right; return left end
local t = { x = 7.5, y = 2 }
word_operand = 2
local numerator = 7.5
local captured = function() return numerator / word_operand end
return divide(-5, 2), compound(9, 2.0), divide(1, -0.0),
	is_nan(divide(0, 0)), (pcall(divide, {}, 2)),
	floor(-5, 2), floor(-5.0, 2), remainder(-5, 2), remainder(5.5, -2), power(-0.0, -3), power(-2, 3), t.x // t.y, captured()
`);

test('AOT division, floor division, compound remainder and power use the BIOS word ABI', () => {
	assert.deepEqual(readCartlibCaseResults(callResultRom.run(division, firmwareCycleLimit)),
		[valueFloatBits(0xc0200000), valueFloatBits(0x40900000), valueFloatBits(0xff800000), valueBool(true), valueBool(false),
			valueInteger(-3), valueFloatBits(0xc0400000), valueInteger(1), valueFloatBits(0xbf000000), valueFloatBits(0xff800000), valueFloatBits(0xc1000000),
			valueFloatBits(0x40400000), valueFloatBits(0x40700000)]);
});

const binary64Read = callResultRom.add(`
local words<const>: *u32 = binary64_probe
words[0], words[1] = 0, 0x80000000
words[2], words[3] = 1, 0x3ff00000
local values<const>: *f64 = binary64_probe
values[2], values[3] = -0.0, 2147483647
return values[0], values[1], words[4], words[5], words[6], words[7], decode_binary(0xbfc00000, 0, 4)
`);

test('the cart compiler loads and stores binary64 as bus words through the BIOS', () => {
	assert.deepEqual(readCartlibCaseResults(callResultRom.run(binary64Read, firmwareCycleLimit)),
		[valueFloatBits(0x80000000), valueFloatBits(0x3f800000),
			valueInteger(0), valueInteger(0x80000000), valueInteger(0xffc00000), valueInteger(0x41dfffff), valueFloatBits(0xbfc00000)]);
});

const retiredRoots = callResultRom.add(`
local weak = setmetatable({}, { __mode = 'v' })
local finished = coroutine.create(function()
	weak[1] = {}
end)
local closed = coroutine.create(function()
	local kept = {}
	weak[2] = kept
	coroutine.yield()
	return kept
end)
assert(coroutine.resume(finished))
assert(coroutine.resume(closed))
assert(coroutine.close(closed))
local message = {}
local failed = coroutine.create(function() error(message) end)
assert(not coroutine.resume(failed))
local closed_ok, closed_message = coroutine.close(failed)
assert(closed_ok == false and closed_message == message)
assert(coroutine.close(failed))
collectgarbage('collect')
return weak[1] == nil, weak[2] == nil,
	coroutine.status(finished) == 'dead', coroutine.status(closed) == 'dead', finished, closed
`);

test('dead coroutines do not root retired activation slots even when the thread object survives', () => {
	const cpu = callResultRom.run(retiredRoots, firmwareCycleLimit);
	const results = readCartlibCaseResults(cpu);
	assert.deepEqual(results.slice(0, 4), [true, true, true, true].map(valueBool));
	assert.equal(results.length, 6);
	for (const value of results.slice(4)) {
		const thread = valuePayload(value);
		assert.equal(cpu.memory.readRamRecordWord(thread + StockThreadField.Backing), 0);
		assert.equal(cpu.memory.readRamRecordWord(thread + StockThreadField.Capacity), 0);
	}
});

const collectionContinuation = callResultRom.add(`
local thread<const> = blua32.payload(coroutine.running())
local pc<const>: *u32 = thread + ${StockThreadField.Pc}
local before<const> = *pc
collectgarbage('collect')
return before, *pc
`);

test('explicit GC publishes the issuing SVC continuation before resuming the mutator', () => {
	const cpu = callResultRom.run(collectionContinuation, firmwareCycleLimit);
	const [before, continuation] = readCartlibCaseResults(cpu).map(valuePayload);
	assert.notEqual(continuation, before);
	assert.equal(instructionOpcode(cpu.memory.readMappedWord(continuation - INSTRUCTION_BYTES)), OpCode.SVC);
});

const callerRecords = callResultRom.add(`
local authored = coroutine.create(function()
	local x = coroutine.yield(0)
	return x + 1
end)
local loaded = coroutine.create(assert(load('local x = coroutine.yield(0); return x + 1')))
assert(coroutine.resume(authored))
assert(coroutine.resume(loaded))
return authored, loaded
`);

test('suspended AOT and loaded calls retain the function record for their saved return PC', () => {
	const cpu = callResultRom.run(callerRecords, firmwareCycleLimit);
	const memory = cpu.memory;
	for (const value of readCartlibCaseResults(cpu)) {
		const thread = valuePayload(value);
		const backing = memory.readRamRecordWord(thread + StockThreadField.Backing);
		const basis = memory.readRamRecordWord(thread + StockThreadField.Basis);
		const link = memory.readRamRecordWord(backing + (basis + GuestCallRegister.Link) * 4);
		const caller = memory.readRamRecordWord(backing + (basis + GuestCallRegister.CallerFunction) * 4);
		assert.notEqual(caller, 0);
		const start = memory.readMappedWord(caller + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
		const end = start + memory.readMappedWord(caller + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET);
		assert.ok(start <= link && link < end, `return PC ${link.toString(16)} belongs to caller ${caller.toString(16)}`);
	}
});

const invalidCallable = callResultRom.add(`
local function invoke(target) return target() end
local loaded<const> = assert(load('return function(target) return target() end'))()
local value<const> = {}
local aot_ok<const>, aot_error<const> = pcall(invoke, value)
local loaded_ok<const>, loaded_error<const> = pcall(loaded, value)
local expected<const> = 'Attempted to call a non-function value.'
return aot_ok, aot_error == expected, loaded_ok, loaded_error == expected
`);

test('both production compilers pass the indirect resolver a callable word pair', () => {
	const cpu = callResultRom.run(invalidCallable, firmwareCycleLimit);
	assert.deepEqual(readCartlibCaseResults(cpu), [valueBool(false), valueBool(true), valueBool(false), valueBool(true)]);
});

const globalPairs = callResultRom.add(`
global_pair_aot = false
global_pair_loaded = false
global_pair_public = false
assert(load('global_pair_loaded = -0.0; global_pair_aot = true'))()
setglobal('global_pair_public', { 73 })
return global_pair_aot, blua32.payload(getglobal('global_pair_loaded')), getglobal('global_pair_public')[1],
	getglobal('global_pair_missing'), (assert(load('return global_pair_missing'))()),
	blua32.tag(global_pair_loaded), blua32.payload(global_pair_loaded),
	blua32.tag(global_pair_public[1]), blua32.payload(global_pair_public[1]),
	assert(load('return blua32.tag(global_pair_loaded), blua32.payload(global_pair_loaded), blua32.payload(global_pair_public[1])'))()
`);

test('AOT, load and setglobal publish global payload/tag pairs', () => {
	const cpu = callResultRom.run(globalPairs, firmwareCycleLimit);
	assert.deepEqual(readCartlibCaseResults(cpu), [valueBool(true), valueInteger(0x80000000), valueInteger(73), valueNil(), valueNil(), valueInteger(ValueTag.Float), valueInteger(0x80000000),
		valueInteger(ValueTag.Integer), valueInteger(73), valueInteger(ValueTag.Float), valueInteger(0x80000000), valueInteger(73)]);
});

const generatedCall = callResultRom.add(`
local f<const> = lua_compiler.syntax_factory
local source<const> = f.chunk(f.block({ f.return_statement({
 f.number_literal(42),
 f.call_expression(f.identifier('spread'), { f.call_expression(f.identifier('tuple'), {}) }),
}) }))
return pcall(lua_compiler.compile_syntax(source, '=tuple-syntax'))
`);
test('firmware O3: generated call syntax retains open results', () => {
	const cpu = callResultRom.run(generatedCall, firmwareCycleLimit);
	assert.deepEqual(readCartlibCaseResults(cpu), [valueBool(true), valueInteger(42), valueInteger(7), valueNil(), valueBool(false), valueInteger(9), valueNil()]);
});

const loadedSvc = callResultRom.add(`
return assert(load('blua32.svc(37); return 40')),
 assert(load('blua32.svc(1, 2); return 40')),
 load('return blua32.svc(37)') == nil, load('blua32.svc()') == nil
`);
test('firmware compiler emits scalar and window SVCs and keeps the following return', () => {
	const cpu = callResultRom.run(loadedSvc, firmwareCycleLimit), memory = cpu.memory;
	const [scalar, window, ...rejected] = readCartlibCaseResults(cpu);
	assert.deepEqual(rejected, [valueBool(true), valueBool(true)]);
	for (const [fn, width] of [[scalar, 0], [window, 2]] as const) {
		const prototype = memory.readRamRecordWord(asClosure(fn, nativeHeapReference(cpu).gc) + CLOSURE_PROTOTYPE_ADDRESS);
		const first = memory.readRamRecordWord(prototype + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
		const end = first + memory.readRamRecordWord(prototype + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET);
		const instructions = [];
		for (let pc = first; pc < end;) {
			const instruction = decodeBlua32InstructionAtPc(memory.ramData(), RAM_BASE, pc);
			instructions.push(instruction);
			pc = instruction.pc + INSTRUCTION_BYTES;
		}
		const svc = instructions.findIndex(({ op }) => op === OpCode.SVC);
		const words = width || 1;
		assert.ok(svc >= words);
		assert.equal(instructions[svc].b, width);
		assert.equal(instructions[svc].c, 0);
		for (let word = 0; word < words; ++word) {
			assert.equal(instructions[svc - words + word].a, instructions[svc].a + word);
		}
		assert.ok(instructions.slice(svc + 1).some(({ op, a, c }) =>
			op === OpCode.JREG && a === GuestCallRegister.Link && c === RegisterJumpMode.Jump));
	}
});

test('firmware O3: retained tuple forwarding allocates no guest wrappers', () => {
	const { cpu, cart, images } = createCartlibProgramHarness(`bss probe_phase: u32
local phase<const>: *u32 = probe_phase
tuple = function(...) return 7, nil, false, 9, nil end
spread = function(...) return ... end
local factory<const> = assert(load('return function(count) for i = 1, count do spread(tuple()) end; return spread(tuple()) end'))
local advance<const> = factory()
advance(64)
collectgarbage('collect')
advance(64)
local finish<const> = function(...)
	*phase = 2
	test_case_results = table.pack(...)
end
*phase = 1
finish(advance(8))
halt_until_irq`);
	const phase = (images.cartImage.header.bssAddress + cart.bss.symbols.find(symbol => symbol.name.endsWith('/bss:probe_phase'))!.offset) & RAM_RECORD_WORD_MASK;
	const occupied = nativeHeapReference(cpu).heapAllocator.managementOffset() + HEAP_LOGICAL_OCCUPIED_OFFSET;
	const { memory } = cpu;
	let previous = 0, reservations = 0;
	const globalCounts: number[] = [];
	memory.watchRamByte(phase);
	memory.watchRamByte(occupied);
	const stop = memory.onRamWrite(offset => {
		const stage = memory.readRamRecordWord(phase);
		if (offset === phase && (stage === 1 || stage === 2))
			globalCounts.push(memory.readRamRecordWord(CPU_FIXED_STACK_BASE + GLOBAL_BANK_OFFSET + GlobalBankField.Count));
		if (stage !== 1) return;
		const bytes = memory.readRamRecordWord(occupied);
		if (offset === occupied && bytes > previous) ++reservations;
		previous = bytes;
	});
	try {
		runGuestToHalt(cpu, firmwareCycleLimit);
	} finally {
		stop();
		memory.unwatchRamByte(phase);
		memory.unwatchRamByte(occupied);
	}
	assert.equal(memory.readRamRecordWord(phase), 2);
	assert.equal(globalCounts.length, 2);
	assert.equal(globalCounts[0], globalCounts[1]);
	assert.equal(reservations, 0, 'forwarding an open tuple must not reserve guest heap storage');
	assert.deepEqual(readCartlibCaseResults(cpu), [valueInteger(7), valueNil(), valueBool(false), valueInteger(9), valueNil()]);
});
