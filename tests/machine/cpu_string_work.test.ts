import { textToByteString } from '../../machine/ts/common/byte_string';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { DmaController } from '../../machine/ts/machine/devices/dma/controller';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { DeviceScheduler } from '../../machine/ts/machine/scheduler/device';
import { valueBool, valueFloat, valueNil, valueInteger } from '../../machine/ts/machine/cpu/value';
import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../machine/ts/spec/blua32/cop0';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { CART_MMIO_BASE, CART_RAM_BASE, CART_ROM_BASE, CART_ROM_SIZE, IO_BASE, RAM_BASE, SYSTEM_ROM_SIZE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { IO_CART_SELECT, IO_IRQ_FLAGS } from '../../machine/ts/spec/bmsx/io';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { compiledEntryAt, publishedValue } from '../helpers/cpu_execution';
import { createCartlibProgramHarness } from '../helpers/cartlib_cpu';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	for (const [op, bc, comparison] of [
		[OpCode.CONCAT, Bc.CONCAT, false], [OpCode.CONCATN, Bc.CONCATN, false],
		[OpCode.LT, Bc.NLTVV, true], [OpCode.LE, Bc.NLEVV, true], [OpCode.EQ, Bc.NEVV, true],
	] as const) {
		test(`text work preserves byte strings at a fixed tariff (${backend}, op=${op})`, () => {
			const halt = comparison ? 5 : 1;
			const text = new Uint8Array((halt + 2) * INSTRUCTION_BYTES);
			writeABC(text, 0, bc, 0, 1, 2);
			if (comparison) {
				writeAJ(text, 1, Bc.JMP, 0, 2);
				writeAD(text, 2, Bc.KBOOL, 0, 1);
				writeAJ(text, 3, Bc.JMP, 0, 1);
				writeAD(text, 4, Bc.KBOOL, 0, 0);
			}
			writeAD(text, halt, Bc.HALT, 0, 0);
			writeAJ(text, halt + 1, Bc.JMP, 0, -2);
			const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: halt + 2, maxStack: 8 }] });
			const { cpu } = createTestSystemCpu(image, backend), entry = image.image.functions[0].codeAddress;
			const grant = BASE_CYCLES[op] + BASE_CYCLES[OpCode.HALT]
				+ (comparison ? BASE_CYCLES[OpCode.JMP] + BASE_CYCLES[OpCode.KBOOL] : 0);
			for (let repeat = 0; repeat < 24; ++repeat) {
				cpu.clearHaltUntilIrq();
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
				const frame = cpu.rootThread.currentFrame!;
				const prefix = repeat % 2 ? 'x'.repeat(1024) : '';
				const right = prefix + textToByteString('a😀雪\0');
				const left = repeat % 3 === 2 ? right : prefix + textToByteString(repeat % 3 === 1 ? 'a😀雪' : 'z😀雪');
				frame.registers.setString(1, cpu.stringPool.intern(left));
				frame.registers.setString(2, cpu.stringPool.intern(right));
				assert.equal(cpu.runUntilDepth(0, grant), RunResult.Halted);
				assert.equal(cpu.instructionBudgetRemaining, 0);
				if (!comparison) assert.equal(cpu.stringPool.bytes(frame.registers.getStringId(0)), left + right);
				else {
					const matched = op === OpCode.LT ? left < right : op === OpCode.LE ? left <= right : left === right;
					assert.equal(publishedValue(frame.registers.get(0)), valueBool(matched));
				}
			}
			if (backend === CpuExecutionBackend.JavaScript) assert.ok(compiledEntryAt(cpu.rootThread.currentFrame!, entry));
		});
	}

	for (const wanted of [0, 1, 2, 6]) test(`select preserves open, discarded and padded ranges (${backend}, C=${wanted})`, () => {
		const text = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeABC(text, 0, Bc.CALL, 0, 5, wanted);
		writeAJ(text, 1, Bc.JMP, 0, -1);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 8 }] });
		const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.currentFrame!, r = frame.registers;
		r.setBuiltinFunction(0, BuiltinFunctionId.Select);
		r.setInteger(1, -3);
		for (let i = 0; i < 3; ++i) r.setInteger(i + 2, i + 10);
		cpu.runUntilDepth(0, 1);
		const count = wanted === 0 ? 3 : wanted - 1;
		// Only the open request (C=0) is a MULTRES producer.
		if (wanted === 0) assert.equal(frame.top, count);
		assert.deepEqual(Array.from({ length: count }, (_, i) => publishedValue(r.get(i))), [valueInteger(10), valueInteger(11), valueInteger(12), valueNil(), valueNil()].slice(0, count));
	});

	for (const selector of ['#', 'invalid']) test(`discarded select still validates its selector (${backend}, ${selector})`, () => {
		const text = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeABC(text, 0, Bc.CALL, 0, 2, 1);
		writeAJ(text, 1, Bc.JMP, 0, -1);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 8 }] });
		const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.currentFrame!;
		frame.registers.setBuiltinFunction(0, BuiltinFunctionId.Select);
		frame.registers.setString(1, cpu.stringPool.intern(selector));
		cpu.runUntilDepth(0, 1);
		if (selector === '#') assert.equal(frame.top, 0);
		else assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
	});

	for (const invalid of [false, true]) test(`string.char checks supplied byte arguments even when results are ignored (${backend}, invalid=${invalid})`, () => {
		const text = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeABC(text, 0, Bc.CALL, 0, 4, 1);
		writeAJ(text, 1, Bc.JMP, 0, -1);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 8 }] });
		const { cpu } = createTestSystemCpu(image, backend), r = cpu.rootThread.currentFrame!.registers;
		r.setBuiltinFunction(0, BuiltinFunctionId.StringChar);
		r.setInteger(1, invalid ? -1 : 65); r.setInteger(2, 0); r.setInteger(3, 0xff);
		cpu.runUntilDepth(0, 1);
		if (invalid) assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
		assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.CALL] - 2, 'fixed CALL and string.char prices');
	});
}

test(`StringSub copies the inclusive raw byte span and resumes at the next instruction`, () => {
	const text = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeABC(text, 0, Bc.CALL, 0, 4, 2);
	writeAD(text, 1, Bc.HALT, 0, 0);
	writeAJ(text, 2, Bc.JMP, 0, -2);
	const functions = [{ firstWord: 0, wordCount: 3, maxStack: 5 }];
	const image = linkRawTestSystemBlua32({ text, functions });
	const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	const pc = image.image.functions[0].codeAddress;
	const input = 'x'.repeat(254) + 'A\x00\xf7B' + 'x'.repeat(42);
	const inputId = cpu.stringPool.intern(input);
	for (const [first, last, expected] of [
		[valueInteger(255), valueInteger(258), 'A\x00\xf7B'],
		[valueFloat(255), valueFloat(258), 'A\x00\xf7B'],
		[valueInteger(256), valueInteger(256), '\x00'],
		[valueInteger(1), valueInteger(300), input],
	] as const) {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
		const f = cpu.rootThread.currentFrame!;
		f.registers.setBuiltinFunction(0, BuiltinFunctionId.StringSub);
		f.registers.setString(1, inputId);
		f.registers.set(2, first);
		f.registers.set(3, last);
		f.top = 4;
		assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.CALL] - 2,
			'CALL and the StringSub primitive');
		assert.equal(f.pc, pc + INSTRUCTION_BYTES);
		assert.equal(cpu.stringPool.bytes(f.registers.getStringId(0)), expected);
	}
});

test(`StringSub rejects noninteger arguments even when its result is discarded`, () => {
	const text = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeABC(text, 0, Bc.CALL, 0, 4, 1);
	writeAD(text, 1, Bc.HALT, 0, 0);
	writeAJ(text, 2, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 5 }] });
	for (const [first, last] of [
		[valueFloat(1.5), valueInteger(2)],
		[valueInteger(1), valueBool(true)],
	]) {
		const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
		const f = cpu.rootThread.currentFrame!;
		f.registers.setBuiltinFunction(0, BuiltinFunctionId.StringSub);
		f.registers.setString(1, cpu.stringPool.intern('ab'));
		f.registers.set(2, first);
		f.registers.set(3, last);
		f.top = 4;
		cpu.runUntilDepth(0, 1);
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
	}
});

test('mapped byte String copies RAM at a fixed price, and never reads an inadmissible device or region', () => {
	const text = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeABC(text, 0, Bc.CALL, 0, 3, 2);
	writeAD(text, 1, Bc.HALT, 0, 0);
	writeAJ(text, 2, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 4 }] });
	const makeOwner = () => {
		const memory = new Memory({ systemRom: image.romBytes, cartridgeSlots: [
			{ rom: Uint8Array.of(0x81, 0x4b), ramByteCount: 2, mailboxPresent: false },
			{ rom: Uint8Array.of(0x22, 0x5a), ramByteCount: null, mailboxPresent: false },
		] }, PSX_MACHINE_SPEC.ramBytes);
		const irq = new IrqController(memory);
		const cpu = new CPU(memory, irq, new ExecutionAddressSpace(memory), CpuExecutionBackend.Interpreter);
		const dma = new DmaController(memory, cpu, irq, new DeviceScheduler(cpu));
		memory.cartridgeController.connect(memory, irq, dma);
		cpu.reset();
		return cpu;
	};
	const cpu = makeOwner(), memory = cpu.memory;
	const source = RAM_BASE + 0x20000;
	const bytes = 'm'.repeat(255) + '\x00\xffK';
	for (let i = 0; i < bytes.length; ++i) memory.writeMappedU8(source + i, bytes.charCodeAt(i));

	function call(owner: typeof cpu, target: number, count: number) {
		owner.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
		const frame = owner.rootThread.currentFrame!;
		frame.registers.setBuiltinFunction(0, BuiltinFunctionId.StringFromBytes);
		frame.registers.setInteger(1, target);
		frame.registers.setInteger(2, count);
		frame.top = 3;
		owner.runUntilDepth(0, 1);
		return frame;
	}

	const frame = call(cpu, source, bytes.length), id = frame.registers.getStringId(0);
	assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.CALL] - 2);
	assert.equal(cpu.stringPool.bytes(id), bytes);
	assert.equal(id, cpu.stringPool.intern(bytes));
	assert.equal(call(cpu, source, bytes.length).registers.getStringId(0), id, 'repeat direct interning returns the same string');
	assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.CALL] - 2);
	memory.writeMappedU8(source + 255, 42);
	assert.equal(cpu.stringPool.bytes(id), bytes, 'result does not retain a live mapping');

	const copy = (address: number, count: number) => call(cpu, address, count).registers.getStringId(0);
	const systemTail = image.romBytes.byteLength - 1;
	assert.equal(cpu.stringPool.bytes(copy(systemTail, 1)), String.fromCharCode(memory.readMappedU8(systemTail)));
	assert.equal(cpu.stringPool.bytes(copy(CART_ROM_BASE, 2)), '\x81K');
	memory.writeMappedU8(CART_RAM_BASE + 1, 0xfe);
	const cartRam = copy(CART_RAM_BASE + 1, 1);
	memory.writeMappedU8(CART_RAM_BASE + 1, 0x11);
	assert.equal(cpu.stringPool.bytes(cartRam), '\xfe');
	memory.writeMappedU32LE(IO_CART_SELECT, 1);
	assert.equal(cpu.stringPool.bytes(copy(CART_ROM_BASE, 2)), '\x22Z');

	let reads = 0;
	memory.mapIoRead(IO_IRQ_FLAGS, null, () => { ++reads; return 67; });
	assert.equal(cpu.stringPool.bytes(call(cpu, IO_IRQ_FLAGS, 0).registers.getStringId(0)), '');
	for (const [address, count] of [
		[IO_IRQ_FLAGS, 1], [memory.ramBusEnd() - 1, 2], [0x0fffffff, 1], [IO_BASE - 1, 2], [source, -1],
		[systemTail, 2], [CART_ROM_BASE + 1, 2], [CART_ROM_BASE, CART_ROM_SIZE], [CART_RAM_BASE + 1, 2],
		[SYSTEM_ROM_SIZE - 1, 2], [CART_RAM_BASE - 1, 2], [CART_MMIO_BASE - 1, 2], [CART_MMIO_BASE, 1],
	]) {
		const rejected = makeOwner();
		rejected.memory.mapIoRead(IO_IRQ_FLAGS, null, () => { ++reads; return 67; });
		call(rejected, address, count);
		assert.equal(rejected.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
	}
	assert.equal(reads, 0);
	call(cpu, CART_RAM_BASE, 1);
	assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT, 'the selected ROM-only card has no RAM source');
});

test('BIOS string.sub normalizes inclusive byte bounds without decoding the input', () => {
	const { cpu } = createCartlibProgramHarness(`
bss raw: u8[300]
raw[254] = 255
raw[255] = 0
raw[256] = 128
raw[257] = 195
local s<const> = string.from_bytes(raw, 300)
local span<const> = string.char(255,0,128,195)
assert(string.sub(s,255,258) == span)
assert(string.sub(s,-46,-43) == span)
assert(string.sub(s,256,256) == string.char(0))
assert(string.sub(s,0,1000) == s)
assert(string.sub(s,258,255) == '' and string.sub(s,1,0) == '')
local dynamic<const> = assert(load('local s, byte = ...; return byte(s,1,2), byte(s,-2,-1)'))
local a,b,c,d = dynamic(span, string.byte)
assert(a == 255 and b == 128 and c == 195 and d == nil)
assert(select("#", dynamic("", string.byte)) == 1) -- non-final CALL adjusts to one nil
`, { optLevel: 3 });
	assert.equal(cpu.runUntilDepth(0, 10_000_000), RunResult.Halted);
	assert.equal(cpu.readLuaFaultReasonWord(), 0);
	assert.equal(cpu.captureRuntimeState().hardHalted, false);
	assert.equal(cpu.getFrameDepth(), 0);
});

test('Lua byte strings preserve relative ranges, exact arguments and zero/multiple results', () => {
	const { cpu } = createCartlibProgramHarness(readFileSync('tests/fixtures/lua_string_ranges.lua', 'utf8'), {optLevel: 3});
	assert.equal(cpu.runUntilDepth(0, 10_000_000), RunResult.Halted);
	assert.equal(cpu.readCauseWord(), 0);
	assert.equal(cpu.getFrameDepth(), 0);
});

const portCode = new Uint8Array(2 * INSTRUCTION_BYTES);
writeAD(portCode, 0, Bc.HALT, 0, 0);
writeAJ(portCode, 1, Bc.JMP, 0, -2);
const portImage = linkRawTestSystemBlua32({ text: portCode, functions: [{ firstWord: 0, wordCount: 2, maxStack: 4 }] });

test('equal-length strings with different bytes remain distinct through interning and slices', () => {
	const { cpu } = createTestSystemCpu(portImage, CpuExecutionBackend.Interpreter), pool = cpu.stringPool;
	// These two prefixes collide under the current hash. The guarantee is the
	// byte-string result, not the hash or bucket an implementation uses.
	const suffix = '\x00\xf7' + 'x'.repeat(257);
	const a = pool.intern('0cuvz5l' + suffix), b = pool.intern('1g7k0l5' + suffix);
	assert.notEqual(a, b);
	assert.equal(pool.byteAt(a, 7), 0); assert.equal(pool.byteAt(b, 8), 0xf7);
	assert.equal(pool.internSlice(a, 7, suffix.length), pool.internSlice(b, 7, suffix.length));
	assert.equal(pool.bytes(pool.internSlice(a, 6, 3)), 'l\x00\xf7');
	assert.ok(pool.compare(a, b) < 0);
	assert.ok(pool.compare(b, a) > 0);
});
