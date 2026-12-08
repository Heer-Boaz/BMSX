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
				assert.equal(cpu.run(grant), RunResult.Halted);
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
		cpu.run(1);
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
		cpu.run(1);
		if (selector === '#') assert.equal(frame.top, 0);
		else assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
	});

}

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
		cpu.run(1);
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
	}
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
	assert.equal(cpu.run(10_000_000), RunResult.Halted);
	assert.equal(cpu.readLuaFaultReasonWord(), 0);
	assert.equal(cpu.captureRuntimeState().hardHalted, false);
	assert.equal(cpu.getFrameDepth(), 0);
});

test('Lua byte strings preserve relative ranges, exact arguments and zero/multiple results', () => {
	const { cpu } = createCartlibProgramHarness(readFileSync('tests/fixtures/lua_string_ranges.lua', 'utf8'), {optLevel: 3});
	assert.equal(cpu.run(10_000_000), RunResult.Halted);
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
