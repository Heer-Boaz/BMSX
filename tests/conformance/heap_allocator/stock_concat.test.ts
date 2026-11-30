import { StringPool } from '../../../machine/ts/machine/cpu/string_pool';
import { nativeHeapReference } from '../../helpers/native_heap/reference';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashBytes, hashText } from '../../../machine/ts/common/hash';
import { CpuRunKind, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { valueBool, valueFloatBits, valueFromTag, valueInteger, valueNil, valuePayload, valueTag, valueToByteString, ValueTag } from '../../../machine/ts/machine/cpu/value';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { applyRuntimeSaveState, captureRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state';
import { decodeRuntimeSaveState, encodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { BLUA32_STRING_HASH_OFFSET, BLUA32_STRING_LENGTH_OFFSET, BLUA32_STRING_RECORD_HEADER_SIZE } from '../../../machine/ts/spec/blua32/image_format';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, RegisterJumpMode } from '../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { IO_IRQ_MASK } from '../../../machine/ts/spec/bmsx/io';
import { CART_ROM_BASE, MAIN_RAM_SIZE, RAM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { cartridgeSlots } from '../../helpers/cartridge';
import { compileCartlibProgram } from '../../helpers/cartlib_cpu';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';
import { decodeBlua32InstructionAtPc } from '../../../toolchain/ts/rompack/blua32_instruction_decode';
import { test } from 'node:test';

const floats = [0x00000001, 0x7f7fffff, 0x80000000, 0x7fc12345, 0xff800000, 0x3f800000, 0x3dcccccd, 0x497423f8, 0x4b18967f];
const source = `
bss report: word[2]
mem[${IO_IRQ_MASK}] = 0
local lead, trail = 'begin\\x00\\xfe/', '/end'
for index = 1, 2 do
	local result<const> = lead .. (-2147483647 - 1) .. ${floats.map(bits => 'blua32.float_from_bits(0x' + bits.toString(16) + ')').join(' .. ')} .. false .. nil .. trail
	report[0], report[1] = blua32.payload(result), blua32.tag(result)
	halt_until_irq
end
`;
const input = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };

test('ordinary cartridge concatenation preserves bytes and a full-arena intern hit across portable saves', async t => {
	const output = mkdtempSync(join(tmpdir(), 'stock-concat-'));
	const native = nativeConformanceRunner('bmsx_machine_conformance_runner', { buildDirectory: join(output, 'native') });
	let complete = false;
	try {
		for (const optLevel of [0, 3] as const) await t.test(`O${optLevel}`, () => {
			const { images } = compileCartlibProgram(source, { optLevel });
			const concatenate = images.systemBiosImports.functions.find(symbol => symbol.path === 'kernel/bios_concat');
			assert.ok(concatenate?.codeAddress !== undefined);
			const report = images.cartImage.header.bssAddress;
			const systemPath = join(output, 'system.rom'), cartPath = join(output, 'cart.rom');
			writeFileSync(systemPath, images.systemRomBytes);
			writeFileSync(cartPath, images.cartRomBytes);
			const runtime = new Runtime({ systemRomBytes: images.systemRomBytes,
				cartridgeSlots: cartridgeSlots(images.cartRomBytes), machineModel: PSX_MACHINE_SPEC }, input);
			runtime.boot();
			const { cpu, memory, scheduler } = runtime.machine, { heapAllocator: arena, stringPool: pool } = nativeHeapReference(cpu);
			const entry = () => {
				cpu.setExecutionHook((_domain, pc) => pc === concatenate.codeAddress && cpu.isUserMode(), SYSTEM_EXECUTION_DOMAIN_MASK, 0);
				let stopped = RunResult.Yielded;
				for (let grant = 0; grant < 2048 && stopped === RunResult.Yielded; ++grant)
					stopped = scheduler.runCpuSlice(0, 8192, undefined, CpuRunKind.Scheduled);
				assert.equal(stopped, RunResult.ExecutionStopped, `missing BIOS concatenation (cause=${cpu.readCauseWord()}, Lua fault=${cpu.readLuaFaultReasonWord()})`);
				cpu.setExecutionHook(null, 0, 0);
				assert.equal(cpu.fixedInterruptActive(), false);
				assert.equal(cpu.activeThread.address, cpu.rootThread.address);
				const frame = cpu.activeThread.currentFrame!;
				const link = valuePayload(frame.registers.get(0));
				const op = decodeBlua32InstructionAtPc(images.cartRomBytes, CART_ROM_BASE, link - INSTRUCTION_BYTES);
				assert.equal(op.op, OpCode.JREG);
				assert.equal(op.c, RegisterJumpMode.Link);
				assert.equal(frame.registers.get(1), valueInteger(floats.length + 5));
				return cpu.activeThread.frameDepth;
			};
			const finish = (depth: number, commands: string[], want: string[]) => {
				for (let grant = 0; grant < 16000 && !cpu.isHaltedUntilIrq(); ++grant) {
					const result = scheduler.runCpuSlice(0, 73, undefined, CpuRunKind.Scheduled);
					commands.push('E 73');
					want.push([result, 73 - cpu.instructionBudgetRemaining,
						memory.ramBusEnd(), cpu.activeCartridgeSlot()].join(' '));
					const epc = cpu.readEpcWord();
					const origin = images.systemSymbols.metadata.debugRanges[(epc - images.systemImage.header.textAddress) / INSTRUCTION_BYTES];
					assert.equal(cpu.fixedInterruptActive(), false, `normal concat fault: cause=${cpu.readCauseWord()}, fault=${cpu.readLuaFaultReasonWord()}, EPC=${epc.toString(16)}, source=${origin?.path}:${origin?.start.line}`);
					assert.equal(cpu.activeThread.frameDepth, depth, 'ordinary BIOS helpers reuse the issuing window');
				}
				assert.ok(cpu.isHaltedUntilIrq());
				assert.equal(cpu.readLuaFaultReasonWord(), 0);
				const result = valueFromTag(memory.readRamRecordWord(report + 4), memory.readRamRecordWord(report));
				assert.equal(valueTag(result), ValueTag.String);
				const address = valuePayload(result), first = address - RAM_BASE;
				const end = first + BLUA32_STRING_RECORD_HEADER_SIZE + pool.byteLength(address);
				commands.push(`H ${first} ${end}`);
				want.push(String(hashBytes(memory.ramData(), first, end - first)));
				return address;
			};
			const replay = (placement: ReturnType<typeof entry>) => {
				scheduler.runCpuSlice(0, 73, undefined, CpuRunKind.Scheduled);
				assert.equal(cpu.readLastExecutionDomain(), -1, 'checkpoint is inside the ordinary BIOS routine');
				assert.equal(cpu.fixedInterruptActive(), false);
				const state = join(output, 'partial.ts'), nativeState = join(output, 'partial.native');
				const trace = join(output, 'trace');
				writeFileSync(state, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
				const commands = ['X', `x ${nativeState}`], want: string[] = [];
				const record = finish(placement, commands, want);
				writeFileSync(trace, commands.join('\n'));
				const actual = execFileSync(native, [systemPath, trace, state, cartPath], { encoding: 'utf8' }).trimEnd().split('\n');
				assert.deepEqual(actual, want);
				applyRuntimeSaveState(runtime, decodeRuntimeSaveState(readFileSync(nativeState),
					PSX_MACHINE_SPEC.ramBytes, PSX_MACHINE_SPEC.gxGpuVramBytes));
				const rerun: string[] = [];
				assert.equal(finish(placement, [], rerun), record);
				assert.deepEqual(rerun, want);
				return record;
			};
			const original = entry();
			const expected = 'begin\x00\xfe/' + [valueInteger(-2147483648), ...floats.map(valueFloatBits), valueBool(false), valueNil()]
				.map(value => valueToByteString(value, pool)).join('') + '/end';
			const before = arena.occupiedBytes();
			const record = replay(original);
			assert.ok(arena.occupiedBytes() > before, 'a miss reserved the result');
			assert.equal(pool.bytes(record), expected);
			assert.equal(memory.readRamRecordWord(record + BLUA32_STRING_LENGTH_OFFSET), expected.length);
			assert.equal(memory.readRamRecordWord(record + BLUA32_STRING_HASH_OFFSET), hashText(expected));

			cpu.clearHaltUntilIrq();
			const second = entry();
			for (let bytes = MAIN_RAM_SIZE >>> 1; bytes >= 16; bytes >>>= 1)
				while (arena.allocate(bytes, true)) { /* exhaust physical backing */ }
			const full = arena.occupiedBytes();
			assert.equal(replay(second), record);
			assert.equal(arena.occupiedBytes(), full, 'an intern hit does not reserve another record');
		});
		complete = true;
	} finally {
		if (complete) rmSync(output, { recursive: true, force: true });
		else t.diagnostic(`Concat evidence retained in ${output}`);
	}
});

test('load() compiles concatenation and its precedence to the same ordinary BIOS entry', t => {
	const dynamic = `
local chunk = assert(load([=[
	return function(first, last, ...)
		return first .. 2 + 3 .. last .. (...)
	end
]=]))
local run = chunk()
return run('d', ':', 'r')
`;
	const { images } = compileCartlibProgram(dynamic);
	const concat = images.systemBiosImports.functions.find(symbol => symbol.path === 'kernel/bios_concat');
	assert.ok(concat?.codeAddress !== undefined);
	const runtime = new Runtime({ systemRomBytes: images.systemRomBytes,
		cartridgeSlots: cartridgeSlots(images.cartRomBytes), machineModel: PSX_MACHINE_SPEC }, input);
	runtime.boot();
	const { cpu, memory, scheduler } = runtime.machine;
	const commands: string[] = [], rows: string[] = [];
	let issued = false;
	cpu.setExecutionHook((_domain, pc) => {
		if (pc !== concat.codeAddress || !cpu.isUserMode()) return false;
		const link = valuePayload(cpu.activeThread.currentFrame!.registers.get(0));
		if (link < RAM_BASE || link >= RAM_BASE + MAIN_RAM_SIZE) return false;
		assert.equal(cpu.fixedInterruptActive(), false);
		const op = decodeBlua32InstructionAtPc(memory.ramData(), RAM_BASE, link - INSTRUCTION_BYTES);
		assert.equal(op.op, OpCode.JREG);
		assert.equal(op.c, RegisterJumpMode.Link);
		issued = true;
		return false;
	}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	let result = RunResult.Yielded;
	for (let grant = 0; grant < 2048 && result === RunResult.Yielded; ++grant) {
		result = scheduler.runCpuSlice(0, 8192, undefined, CpuRunKind.Scheduled);
		commands.push('E 8192');
		rows.push([result, 8192 - cpu.instructionBudgetRemaining, memory.ramBusEnd(), cpu.activeCartridgeSlot()].join(' '));
	}
	assert.equal(result, RunResult.Halted);
	assert.ok(issued, 'the call was issued by real dynamically generated code in RAM');
	const [value] = runtime.readCompletionValues();
	assert.equal(valueTag(value), ValueTag.String);
	assert.equal(new StringPool(cpu.memory).bytes(valuePayload(value)), 'd5:r');
	const output = mkdtempSync(join(tmpdir(), 'stock-load-concat-'));
	t.after(() => rmSync(output, { recursive: true, force: true }));
	const system = join(output, 'system.rom'), cart = join(output, 'cart.rom'), trace = join(output, 'trace');
	writeFileSync(system, images.systemRomBytes);
	writeFileSync(cart, images.cartRomBytes);
	commands.push('c');
	rows.push(`1 ${valueTag(value)} ${valuePayload(value)}`);
	writeFileSync(trace, commands.join('\n'));
	const native = nativeConformanceRunner('bmsx_machine_conformance_runner', { buildDirectory: join(output, 'native') });
	assert.deepEqual(execFileSync(native, [system, trace, '-', cart], { encoding: 'utf8' }).trimEnd().split('\n'), rows);
});
