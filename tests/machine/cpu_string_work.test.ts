import { textToByteString } from '../../machine/ts/common/byte_string';
import assert from 'node:assert/strict';
import test from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { MAPPED_PAGE_BYTE_MASK } from '../../machine/ts/machine/memory/mapped_page';
import { BuiltinResults } from '../../machine/ts/machine/cpu/builtin_values';
import { CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { DmaController } from '../../machine/ts/machine/devices/dma/controller';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { DeviceScheduler } from '../../machine/ts/machine/scheduler/device';
import { valueBool, valueFloat, valueNil, valueInteger } from '../../machine/ts/machine/cpu/value';
import { LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_OUT_OF_MEMORY } from '../../machine/ts/spec/blua32/cop0';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { CART_MMIO_BASE, CART_RAM_BASE, CART_ROM_BASE, CART_ROM_SIZE, IO_BASE, MAIN_RAM_SIZE, RAM_BASE, SYSTEM_ROM_SIZE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { IO_CART_SELECT, IO_IRQ_FLAGS } from '../../machine/ts/spec/bmsx/io';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';
import { createCartlibProgramHarness } from '../helpers/cartlib_cpu';

for (const backend of [CpuExecutionBackend.Interpreter]) {
	for (const op of [OpCode.CONCAT, OpCode.CONCATN, OpCode.LT, OpCode.LE, OpCode.EQ]) {
		test(`text work uses byte lengths on cold and compiled execution (${backend}, op=${op})`, () => {
			const text = new Uint8Array(4 * INSTRUCTION_BYTES);
			writeInstruction(text, 0, op, 0, 1, 2);
			for (let i = 1; i < 4; ++i) writeInstruction(text, i, OpCode.JMP, 0, 63, 63, 255);
			const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 4, maxStack: 8 }] });
			const { cpu } = createTestSystemCpu(image, backend);
			for (let repeat = 0; repeat < 24; ++repeat) {
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
				const frame = cpu.rootThread.currentFrame!;
				// Alternating unequal/equal interned operands also proves that intern
				// hits and comparison early-outs do not determine the cycle debit.
				const right = textToByteString('a😀雪\0');
				const left = repeat % 3 === 2 ? right : textToByteString(repeat % 3 === 1 ? 'a😀雪' : 'z😀雪');
				frame.registers.setString(1, cpu.stringPool.intern(left));
				frame.registers.setString(2, cpu.stringPool.intern(right));
				cpu.runUntilDepth(0, 1);
				const length = left.length + right.length;
				const cycles = BASE_CYCLES[op] + (op === OpCode.CONCAT ? length : op === OpCode.CONCATN ? 2 + length : op === OpCode.EQ ? 0 : Math.min(left.length, right.length));
				assert.equal(cpu.instructionBudgetRemaining, 1 - cycles);
				if (op === OpCode.CONCAT || op === OpCode.CONCATN) assert.equal(cpu.stringPool.bytes(frame.registers.getStringId(0)), left + right);
				else {
					const matched = op === OpCode.LT ? left < right : op === OpCode.LE ? left <= right : left === right;
					assert.equal(frame.pc, image.image.functions[0].codeAddress + (matched ? 2 : 1) * INSTRUCTION_BYTES);
				}
			}
			if (backend === CpuExecutionBackend.JavaScript) assert.ok(cpu.rootThread.currentFrame!.decodedPage!.compiledBlocks, 'the warm cases actually compile');
		});
	}

	test(`select clips INT_MIN and materializes only demanded results (${backend})`, () => {
		const text = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeInstruction(text, 0, OpCode.CALL, 0, 34, 2);
		writeInstruction(text, 1, OpCode.JMP, 0, 63, 63, 255);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 40 }] });
		const { cpu } = createTestSystemCpu(image, backend);
		const originalPush = BuiltinResults.prototype.push;
		let produced = 0;
		BuiltinResults.prototype.push = function (...args: Parameters<typeof originalPush>) { produced += 1; return originalPush.apply(this, args); };
		try {
			for (const selector of [-2147483648, 0, -32, -1, 1, 32, 33]) {
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
				const r = cpu.rootThread.currentFrame!.registers;
				r.setBuiltinFunction(0, BuiltinFunctionId.Select);
				r.setInteger(1, selector);
				for (let i = 1; i <= 32; ++i) r.setInteger(i + 1, i);
				produced = 0; cpu.runUntilDepth(0, 1);
				assert.equal(r.get(0), selector === 33 ? valueNil() : valueInteger(selector === -1 || selector === 32 ? 32 : 1));
				assert.equal(produced, selector === 33 ? 0 : 1, 'fixed one-result consumers must not copy the unused suffix');
			}
		} finally { BuiltinResults.prototype.push = originalPush; }
	});

	for (const wanted of [0, 1, 2, 6]) test(`select preserves open, discarded and padded ranges (${backend}, C=${wanted})`, () => {
		const text = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeInstruction(text, 0, OpCode.CALL, 0, 5, wanted);
		writeInstruction(text, 1, OpCode.JMP, 0, 63, 63, 255);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 8 }] });
		const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.currentFrame!, r = frame.registers;
		r.setBuiltinFunction(0, BuiltinFunctionId.Select);
		r.setInteger(1, -2147483648);
		for (let i = 0; i < 3; ++i) r.setInteger(i + 2, i + 10);
		cpu.runUntilDepth(0, 1);
		const count = wanted === 0 ? 3 : wanted - 1;
		assert.equal(frame.top, count);
		assert.deepEqual(Array.from({ length: count }, (_, i) => r.get(i)), [valueInteger(10), valueInteger(11), valueInteger(12), valueNil(), valueNil()].slice(0, count));
	});

	for (const selector of ['#', 'invalid']) test(`discarded select still validates its selector (${backend}, ${selector})`, () => {
		const text = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeInstruction(text, 0, OpCode.CALL, 0, 2, 1);
		writeInstruction(text, 1, OpCode.JMP, 0, 63, 63, 255);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 8 }] });
		const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.currentFrame!;
		frame.registers.setBuiltinFunction(0, BuiltinFunctionId.Select);
		frame.registers.setString(1, cpu.stringPool.intern(selector));
		cpu.runUntilDepth(0, 1);
		if (selector === '#') assert.equal(frame.top, 0);
		else assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
	});

	for (const invalid of [false, true]) test(`string.char charges supplied byte arguments even when results are ignored (${backend}, invalid=${invalid})`, () => {
		const text = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeInstruction(text, 0, OpCode.CALL, 0, 4, 1);
		writeInstruction(text, 1, OpCode.JMP, 0, 63, 63, 255);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 8 }] });
		const { cpu } = createTestSystemCpu(image, backend), r = cpu.rootThread.currentFrame!.registers;
		r.setBuiltinFunction(0, BuiltinFunctionId.StringChar);
		r.setInteger(1, invalid ? -1 : 65); r.setInteger(2, 0); r.setInteger(3, 0xff);
		cpu.runUntilDepth(0, 1);
		if (invalid) assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
		assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.CALL] - 2 - 3, 'CALL base + builtin 2 + three supplied byte arguments');
	});
}

for (const wide of [false, true]) {
	test(`StringSlice charges the inclusive raw byte span and resumes at the next instruction (WIDE=${wide})`, () => {
		const base = wide ? 256 : 0, callWord = wide ? 1 : 0;
		const text = new Uint8Array((callWord + 2) * INSTRUCTION_BYTES);
		if (wide) writeInstruction(text, 0, OpCode.WIDE, 1, 0, 0);
		writeInstruction(text, callWord, OpCode.CALL, 0, 4, 2);
		writeInstruction(text, callWord + 1, OpCode.HALT, 0, 0, 0);
		const functions = [{ firstWord: 0, wordCount: callWord + 2, maxStack: base + 5 }];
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
			f.registers.setBuiltinFunction(base, BuiltinFunctionId.StringSlice);
			f.registers.setString(base + 1, inputId);
			f.registers.set(base + 2, first);
			f.registers.set(base + 3, last);
			f.top = base + 4;
			assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
			assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.CALL] - 2 - expected.length - 1,
				'CALL, tier two, inclusive byte count and one placed result');
			assert.equal(f.pc, pc + (callWord + 1) * INSTRUCTION_BYTES);
			assert.equal(f.top, base + 1);
			assert.equal(cpu.stringPool.bytes(f.registers.getStringId(base)), expected);
		}
	});

	test(`StringSlice admits endpoints even when its result is discarded (WIDE=${wide})`, () => {
		const base = wide ? 256 : 0, callWord = wide ? 1 : 0;
		const text = new Uint8Array((callWord + 2) * INSTRUCTION_BYTES);
		if (wide) writeInstruction(text, 0, OpCode.WIDE, 1, 0, 0);
		writeInstruction(text, callWord, OpCode.CALL, 0, 4, 1);
		writeInstruction(text, callWord + 1, OpCode.HALT, 0, 0, 0);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: callWord + 2, maxStack: base + 5 }] });
		for (const [first, last] of [
			[valueInteger(0), valueInteger(2)],
			[valueInteger(2), valueInteger(1)],
			[valueInteger(1), valueInteger(3)],
			[valueFloat(1.5), valueInteger(2)],
			[valueInteger(1), valueBool(true)],
		]) {
			const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
			const f = cpu.rootThread.currentFrame!;
			f.registers.setBuiltinFunction(base, BuiltinFunctionId.StringSlice);
			f.registers.setString(base + 1, cpu.stringPool.intern('ab'));
			f.registers.set(base + 2, first);
			f.registers.set(base + 3, last);
			f.top = base + 4;
			cpu.runUntilDepth(0, 1);
			assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
		}
	});
}

test('mapped byte String copies RAM, charges by span, and never reads an inadmissible device or region', () => {
	const text = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.CALL, 0, 3, 2);
	writeInstruction(text, 1, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 4 }] });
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
	assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.CALL] - 2 - bytes.length - 1);
	assert.equal(cpu.stringPool.bytes(id), bytes);
	assert.equal(id, cpu.stringPool.intern(bytes));
	assert.equal(call(cpu, source, bytes.length).registers.getStringId(0), id, 'repeat direct interning returns the same string');
	assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.CALL] - 2 - bytes.length - 1);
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
assert(string.sub(s,255.75,258.9) == span)
assert(string.sub(s,256,256) == string.char(0))
assert(string.sub(s,0,1000) == s and string.sub(s,nil) == s)
assert(string.sub(s,258,255) == '' and string.sub(s,1,0) == '')
`, { optLevel: 3 });
	assert.equal(cpu.runUntilDepth(0, 10_000_000), RunResult.Halted);
	assert.equal(cpu.readLuaFaultReasonWord(), 0);
	assert.equal(cpu.captureRuntimeState().hardHalted, false);
	assert.equal(cpu.getFrameDepth(), 0);
});

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	for (const op of [OpCode.LT, OpCode.LE]) test(`String order retires across grants and restores its byte position (${backend}, ${op})`, () => {
		const code = new Uint8Array(4 * INSTRUCTION_BYTES);
		writeInstruction(code, 0, op, 0, 1, 2);
		for (let i = 1; i < 4; ++i) writeInstruction(code, i, OpCode.JMP, 0, 63, 63, 255);
		const image = linkRawTestSystemBlua32({ text: code, functions: [{ firstWord: 0, wordCount: 4, maxStack: 4 }] });
		const { cpu, memory } = createTestSystemCpu(image, backend);
		const pc = image.image.functions[0].codeAddress;
		const a = cpu.stringPool.intern('x'.repeat(513)), b = cpu.stringPool.intern('x'.repeat(512) + 'y');
		const frame = cpu.rootThread.currentFrame!;
		frame.registers.setString(1, a); frame.registers.setString(2, op === OpCode.LE ? a : b); frame.top = 3;
		for (let i = 0; i < 24; ++i) {
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
			cpu.runUntilDepth(0, BASE_CYCLES[op] + 513);
		}
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(frame.decodedPage!.compiledBlocks!.entries[(pc & MAPPED_PAGE_BYTE_MASK) >>> 2]);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
		cpu.runUntilDepth(0, BASE_CYCLES[op] + 7);
		const anchor = cpu.captureRuntimeState(), ram = memory.captureSaveState();
		assert.equal(cpu.instructionBudgetRemaining, 0);
		for (const step of [1, 129]) {
			memory.restoreSaveState(ram); cpu.restoreRuntimeState(anchor);
			const live = cpu.activeThread.currentFrame!;
			live.registers.setString(1, b); live.registers.setString(2, a);
			cpu.requestNonMaskableInterrupt(); assert.equal(cpu.enterPendingInterrupt(), false);
			for (let remaining = 506; remaining;) {
				const grant = Math.min(remaining, step);
				cpu.runUntilDepth(0, grant); remaining -= grant;
				assert.equal(cpu.instructionBudgetRemaining, 0);
				assert.equal(cpu.activeThread.currentFrame!.pc, pc + (remaining ? 4 : 8));
			}
		}
	});
}

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) test(`concat restores its operands, result and charge (${backend})`, () => {
	const code = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(code, 0, OpCode.CONCATN, 1, 1, 3); writeInstruction(code, 1, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text: code, functions: [{ firstWord: 0, wordCount: 2, maxStack: 8 }] });
	const { cpu, memory } = createTestSystemCpu(image, backend); const frame = cpu.rootThread.currentFrame!, pool = cpu.stringPool;
	const source = 'g'.repeat(127) + '\xff\x00' + 'g'.repeat(384);
	const a = pool.intern(source), tail = pool.intern('tail');
	const existing = pool.intern(source + '-12345tail');
	frame.registers.setString(1, a); frame.registers.setInteger(2, -12345); frame.registers.setString(3, tail);
	frame.registers.setString(4, existing); frame.top = 5;
	cpu.runUntilDepth(0, BASE_CYCLES[OpCode.CONCATN] + 3 + 129);
	const anchor = cpu.captureRuntimeState(), ram = memory.captureSaveState();
	assert.equal(cpu.instructionBudgetRemaining, 0); assert.equal(frame.registers.getStringId(1), a);
	for (const grant of [1, 173]) {
		memory.restoreSaveState(ram); cpu.restoreRuntimeState(anchor);
		const live = cpu.activeThread.currentFrame!;
		live.registers.setBoolean(3, true); cpu.requestNonMaskableInterrupt(); assert.equal(cpu.enterPendingInterrupt(), false);
		for (let left = source.length + 10 - 129; left;) {
			const n = Math.min(grant, left); cpu.runUntilDepth(0, n); left -= n;
			assert.equal(cpu.instructionBudgetRemaining, 0);
			assert.equal(live.registers.getStringId(1), left ? a : existing);
		}
		assert.equal(cpu.captureRuntimeState().concat, null);
	}
});

test('a wide CONCATN samples each register on its own cycle across GC and restore', () => {
	const count = 65, code = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeInstruction(code, 0, OpCode.CONCATN, 1, 1, 1, 1);
	writeInstruction(code, 1, OpCode.HALT, 0, 0, 0); writeInstruction(code, 2, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text: code, functions: [
		{ firstWord: 0, wordCount: 2, maxStack: count + 1 }, { firstWord: 2, wordCount: 1 }], exceptionFunctionIndex: 1 });
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter), pool = cpu.stringPool;
	const frame = cpu.rootThread.currentFrame!, empty = pool.intern(''), first = pool.intern('first'), last = pool.intern('unread');
	for (let i = 1; i <= count; ++i) frame.registers.setString(i, empty);
	frame.registers.setString(2, first); frame.registers.setString(count, last); frame.top = 1;
	cpu.runUntilDepth(0, BASE_CYCLES[OpCode.CONCATN] + 1);
	const zero = cpu.captureRuntimeState(), ram = memory.captureSaveState();
	assert.equal(zero.concat!.registersLeft, 64); assert.equal(zero.concat!.nextRegister, 2); assert.equal(zero.concat!.length, 0);
	cpu.requestNonMaskableInterrupt(); assert.equal(cpu.enterPendingInterrupt(), false);
	frame.registers.setBoolean(1, false);
	for (let i = 2; i <= count; ++i) frame.registers.setString(i, empty);
	cpu.runUntilDepth(0, 63); assert.equal(frame.registers.get(1), valueBool(false));
	cpu.runUntilDepth(0, 1); assert.equal(frame.registers.getStringId(1), empty); assert.equal(cpu.instructionBudgetRemaining, 0);
	memory.restoreSaveState(ram); cpu.restoreRuntimeState(zero);
	cpu.runUntilDepth(0, 1);
	const live = cpu.activeThread.currentFrame!; live.registers.setNil(2); live.registers.setInteger(3, -7);
	cpu.collectTrackedHeapBytes();
	assert.equal(pool.find('first'), first); assert.equal(pool.find('unread'), last);
	const state = cpu.captureRuntimeState(), savedRam = memory.captureSaveState();
	cpu.runUntilDepth(0, count - 2); const expected = 'first-7unread';
	assert.equal(cpu.instructionBudgetRemaining, 0); assert.equal(live.registers.getStringId(1), empty);
	cpu.runUntilDepth(0, expected.length); assert.equal(pool.bytes(live.registers.getStringId(1)), expected);
	assert.equal(cpu.instructionBudgetRemaining, 0);
	memory.restoreSaveState(savedRam); cpu.restoreRuntimeState(state);
	const part = pool.intern('h'.repeat(MAIN_RAM_SIZE / 32));
	for (let i = 3; i <= count; ++i) cpu.activeThread.currentFrame!.registers.setString(i, part);
	cpu.runUntilDepth(0, count - 2);
	assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_OUT_OF_MEMORY);
	assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress); assert.equal(cpu.captureRuntimeState().concat, null);
	assert.equal(cpu.instructionBudgetRemaining, -MAIN_RAM_SIZE);
});

test('incremental collection budgets CONCATN roots while the input frontier advances', () => {
	const count = 48, code = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(code, 0, OpCode.CONCATN, 0, 1, count); writeInstruction(code, 1, OpCode.HALT, 0, 0, 0);
	const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({ text: code,
		functions: [{ firstWord: 0, wordCount: 2, maxStack: count + 1 }] }), CpuExecutionBackend.Interpreter);
	const frame = cpu.rootThread.currentFrame!, ids: number[] = [];
	let expected = '';
	for (let i = 0; i < count; ++i) {
		const text = String.fromCharCode(65 + i).repeat(16);
		const id = cpu.stringPool.intern(text);
		ids.push(id); expected += text; frame.registers.setString(i + 1, id);
	}
	frame.top = count + 1;
	cpu.runUntilDepth(0, BASE_CYCLES[OpCode.CONCATN] + count);
	frame.registers.clear(count + 1);
	const step = () => cpu.gc.finalMarkPending() ? cpu.gc.stepFinalMark(2) : cpu.gc.step(valueNil(), valueNil(), valueNil(), 0, false, 2);
	const color = memory.readRamRecordByte(ids[0] + 1);
	step();
	cpu.runUntilDepth(0, 7 * 16);
	while (cpu.gc.active() && !cpu.gc.finalMarkPending()) {
		assert.equal(memory.readRamRecordByte(ids[0] + 1), color, 'ordinary marking does not walk the pending operands');
		step();
	}
	assert.ok(cpu.gc.finalMarkPending());
	while (memory.readRamRecordByte(ids[7] + 1) === color && cpu.gc.finalMarkPending()) step();
	assert.notEqual(memory.readRamRecordByte(ids[7] + 1), color);
	assert.equal(memory.readRamRecordByte(ids[8] + 1), color, 'the stopped grant ended inside the operand bank');
	const state = cpu.captureRuntimeState(), ram = memory.captureSaveState();
	for (const grant of [2, 17]) {
		memory.restoreSaveState(ram); cpu.restoreRuntimeState(state);
		while (cpu.gc.active()) {
			if (cpu.gc.finalMarkPending()) cpu.gc.stepFinalMark(grant);
			else step();
		}
		for (let i = 0; i < count; ++i)
			assert.equal(cpu.stringPool.find(expected.slice(i * 16, i * 16 + 16)), i < 7 ? undefined : ids[i]);
		cpu.runUntilDepth(0, (count - 7) * 16);
		assert.equal(cpu.stringPool.bytes(cpu.rootThread.currentFrame!.registers.getStringId(0)), expected);
	}
});

const portCode = new Uint8Array(INSTRUCTION_BYTES);
writeInstruction(portCode, 0, OpCode.HALT, 0, 0, 0);
const portImage = linkRawTestSystemBlua32({ text: portCode, functions: [{ firstWord: 0, wordCount: 1, maxStack: 4 }] });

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
	assert.ok(pool.compareBytes(a, b, 0, 7) < 0);
	assert.equal(pool.compareBytes(a, b, 7, suffix.length), 0);
});
