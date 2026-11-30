import { nativeHeapReference } from '../../helpers/native_heap/reference';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hashBytes } from '../../../machine/ts/common/hash';
import { FrameField } from '../../../machine/ts/machine/cpu/call_state';
import { CpuRunKind, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { TableRecords } from '../../../toolchain/ts/firmware/stock_tables';
import { valueFloat, valueInteger, valueNil, valuePayload, valueString } from '../../../machine/ts/machine/cpu/value';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { captureRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state';
import { encodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { CPU_CAUSE_CODE_RESERVED_INSTRUCTION } from '../../../machine/ts/spec/blua32/cop0';
import { BASE_OPERAND_BC_BITS, EXT_B_BITS, EXT_C_BITS, INSTRUCTION_BYTES, MAX_LOW_OPERAND, MAX_OPERAND_BITS, writeInstruction } from '../../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { CPU_INTERRUPTED_CONTEXT_ADDRESS, RAM_BASE, SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { decodeBlua32InstructionAtPc } from '../../../toolchain/ts/rompack/blua32_instruction_decode';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { cartridgeSlots } from '../../helpers/cartridge';
import { runGuestToHalt } from '../../helpers/cpu_execution';
import { linkManagedTestSystem } from '../../helpers/managed_system';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

const native = nativeConformanceRunner('bmsx_heap_service_conformance_runner');
const input = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };
const cases = [
	{ label: 'GETT', op: OpCode.GETT, read: 'target[1]', forwarded: false, opt: 3 },
	{ label: 'GETFIELD', op: OpCode.GETFIELD, read: 'target[1]', forwarded: false, opt: 3 },
	{ label: 'GETI', op: OpCode.GETI, read: 'target[1]', forwarded: false, opt: 3 },
	{ label: 'RESERVED_20', op: OpCode.RESERVED_20, read: 'target[1]', forwarded: false, opt: 3 },
	{ label: 'RESERVED_21', op: OpCode.RESERVED_21, read: 'target[1]', forwarded: false, opt: 3 },
	{ label: 'RESERVED_0A', op: OpCode.RESERVED_0A, read: 'target[1]', forwarded: false, opt: 3 },
	{ label: 'SETI', op: OpCode.SETI, read: 'target[1]', forwarded: false, opt: 3 },
	{ label: 'SETT with an integral Float key', op: OpCode.SETT, read: 'target[key]', forwarded: false, opt: 0 },
	{ label: 'WIDE SETFIELD on a receiver with __newindex', op: OpCode.SETFIELD, read: 'target.missing', forwarded: true, opt: 0 },
] as const;

// Use the managed guest for boot, the protected call and the real BIOS
// exception vector, but author the retired SET encoding explicitly
// in a reserved TEXT range instead of asking Lua assignment to emit it.
function installRawStore(image: ReturnType<typeof linkManagedTestSystem>, symbol: string,
	reservedWord: number, op: typeof cases[number]['op'], value: number, field: string): Uint8Array {
	const { layout, symbols } = image;
	const index = symbols.metadata.functionIds.findIndex(id => id.endsWith(`/local:${symbol}`));
	assert.ok(index >= 0);
	const pc = layout.functions[index].codeAddress + reservedWord * INSTRUCTION_BYTES;
	const word = (pc - layout.header.textAddress) / INSTRUCTION_BYTES;
	assert.equal(decodeBlua32InstructionAtPc(layout.textBytes, layout.header.textAddress, pc).op, OpCode.HALT);
	if (op === OpCode.SETFIELD) {
		const key = layout.constants.indexOf(field);
		assert.ok(key >= 0);
		assert.equal(decodeBlua32InstructionAtPc(layout.textBytes, layout.header.textAddress, pc + INSTRUCTION_BYTES).op, OpCode.HALT);
		writeInstruction(layout.textBytes, word, OpCode.WIDE, 0, key >>> BASE_OPERAND_BC_BITS, 0, 17);
		writeInstruction(layout.textBytes, word + 1, op, 0, key & MAX_LOW_OPERAND, value,
			((key >>> MAX_OPERAND_BITS) & ((1 << EXT_B_BITS) - 1)) << EXT_C_BITS);
	} else writeInstruction(layout.textBytes, word, op, 0, op === OpCode.RESERVED_20 ? MAX_LOW_OPERAND : 1, value);
	return writeTestBlua32Rom(image);
}

for (const scenario of cases) test(`reserved table-store encoding: ${scenario.label}`, t => {
	const image = linkManagedTestSystem(`
local entries<const> = require('bmsx/startup')
local protect<const> = blua32.closure(entries.protected_call)
${scenario.forwarded ? "local set_meta<const> = require('kernel/set_metatable')" : ''}
local function issue(receiver, key, value)
	halt_until_irq
	halt_until_irq
	${scenario.op === OpCode.SETFIELD ? 'halt_until_irq' : ''}
	return 23
end
local target = {}
local receiver = ${scenario.forwarded ? 'set_meta({}, { __newindex = target })' : 'target'}
local key = 1025.0
local ok, result = protect(issue, receiver, key, 61)
return ok, result, ${scenario.read}
`, scenario.opt);
	const rom = installRawStore(image, 'issue', 1, scenario.op, 2, 'missing');
	const runtime = new Runtime({ systemRomBytes: rom, cartridgeSlots: cartridgeSlots(), machineModel: PSX_MACHINE_SPEC }, input);
	runtime.boot();
	const { cpu, memory, scheduler } = runtime.machine, { tables } = nativeHeapReference(cpu).gc;
	runGuestToHalt(cpu, 4_194_304);
	assert.equal(cpu.isHaltedUntilIrq(), true);
	cpu.clearHaltUntilIrq();
	const thread = cpu.activeThread, owner = thread.address, depth = thread.frameDepth, caller = thread.currentFrame!;
	const decode = () => decodeBlua32InstructionAtPc(rom, SYSTEM_ROM_BASE, caller.pc);
	for (let i = 0; decode().op !== scenario.op && i < 16; ++i)
		assert.equal(scheduler.runCpuSlice(0, 1, undefined, CpuRunKind.Scheduled), RunResult.Yielded);
	const issuePc = caller.pc, issue = decode();
	assert.equal(issue.op, scenario.op);
	if (issue.op === OpCode.RESERVED_20) assert.ok(issue.b >= caller.registers.capacity());
	const original = valuePayload(caller.registers.get(issue.a));
	const key = issue.op === OpCode.SETFIELD ? valueString(nativeHeapReference(cpu).stringPool.find('missing')!)
		: valueInteger(issue.op === OpCode.SETI ? 1 : 1025);
	if (issue.op === OpCode.SETT) assert.equal(caller.registers.get(issue.b), valueFloat(1025));
	const receiver = scenario.forwarded ? valuePayload(tables.getStringKey(
		tables.metatableAddress(original), nativeHeapReference(cpu).stringPool.find('__newindex')!)) : original;
	assert.equal(tables.arrayCapacity(receiver), 0);
	assert.equal(tables.hashSize(receiver), 0);

	const dir = mkdtempSync(join(tmpdir(), 'reserved-table-stores-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const romPath = join(dir, 'system.rom'), trace = join(dir, 'trace'), seed = join(dir, 'seed');
	writeFileSync(romPath, rom);
	writeFileSync(seed, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
	const commands = ['X'], expected: string[] = [];
	function grant(cycles: number) {
		const result = scheduler.runCpuSlice(0, cycles, undefined, CpuRunKind.Scheduled);
		commands.push(`E ${cycles}`);
		expected.push(`${result} ${cycles - cpu.instructionBudgetRemaining} ${memory.ramBusEnd()} ${cpu.activeCartridgeSlot()}`);
		return result;
	}
	assert.equal(grant(1), RunResult.Yielded);
	assert.equal(1 - cpu.instructionBudgetRemaining, BASE_CYCLES[scenario.op]);
	assert.equal(cpu.fixedInterruptActive(), true);
	assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
	assert.equal(cpu.readEpcWord(), issuePc);
	assert.equal(memory.readRamRecordWord(CPU_INTERRUPTED_CONTEXT_ADDRESS), owner);
	assert.equal(cpu.readThreadFrameWord(owner, depth - 1, FrameField.Pc), issuePc);
	assert.equal(tables.get(receiver, key), valueNil());
	assert.equal(tables.arrayCapacity(receiver), 0);
	assert.equal(tables.hashSize(receiver), 0);
	commands.push('Z');
	expected.push(`${CPU_CAUSE_CODE_RESERVED_INSTRUCTION} 0 ${issuePc}`);
	const offset = receiver - RAM_BASE;
	commands.push(`H ${offset} ${offset + TableRecords.HEADER_BYTES}`);
	expected.push(String(hashBytes(memory.ramData(), offset, TableRecords.HEADER_BYTES)));
	writeFileSync(trace, commands.join('\n'));
	assert.deepEqual(execFileSync(native, [romPath, trace, seed], { encoding: 'utf8' }).trimEnd().split('\n'), expected);
});
