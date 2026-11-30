import { StringPool } from '../../../machine/ts/machine/cpu/string_pool';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FrameField, FRAME_WINDOW_MASK } from '../../../machine/ts/machine/cpu/call_state';
import { CpuExecutionBackend } from '../../../machine/ts/machine/cpu/compiled_block';
import { CpuRunKind, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { valueInteger, valuePayload, valueTag, ValueTag } from '../../../machine/ts/machine/cpu/value';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { captureRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state';
import { encodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { INSTRUCTION_BYTES } from '../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { decodeBlua32InstructionAtPc } from '../../../toolchain/ts/rompack/blua32_instruction_decode';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { cartridgeSlots } from '../../helpers/cartridge';
import { linkManagedTestSystem } from '../../helpers/managed_system';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

test('nested software calls create Strings and Tables on the same physical register window', t => {
	const mix = Array.from({ length: 50 }, (_, i) => `x = x + ${i + 1}`).join('\n');
	const linked = linkManagedTestSystem(`bss marker: word
local function make(x)
	${mix}
	local table = {}
	return "part:" .. x, table
end
local function relay(x)
	${mix}
	return make(x)
end
*marker = 901
local saved = *marker
local string, table = relay(7)
return saved, string, table`, 3);
	const { layout, symbols } = linked;
	const index = symbols.metadata.functionIds.indexOf('module:main/entry/local:make');
	const caller = symbols.metadata.functionIds.indexOf('module:main/entry');
	assert.equal(symbols.metadata.softwareFramesByFunction[index]?.entry, true);
	const { codeAddress, codeByteCount } = layout.functions[index];
	const targets = new Set(linked.biosImports.functions.filter(symbol => symbol.path === 'kernel/bios_create_table'
		|| symbol.path === 'kernel/bios_concat').map(symbol => symbol.codeAddress));
	assert.equal(targets.size, 2);
	const sites = new Map<number, number>();
	for (let pc = codeAddress; pc < codeAddress + codeByteCount;) {
		const row = decodeBlua32InstructionAtPc(layout.textBytes, layout.header.textAddress, pc);
		assert.notEqual(row.op, OpCode.CALL);
		assert.notEqual(row.op, OpCode.RET);
		assert.notEqual(row.op, OpCode.SVC);
		const next = row.pc + INSTRUCTION_BYTES;
		if (row.op === OpCode.JAL) {
			const target = next + row.sbx * INSTRUCTION_BYTES;
			if (targets.has(target)) sites.set(target, next);
		}
		pc = next;
	}
	assert.equal(sites.size, 2);
	const romBytes = writeTestBlua32Rom(linked);
	const runtime = new Runtime({ systemRomBytes: romBytes, cartridgeSlots: cartridgeSlots(), machineModel: PSX_MACHINE_SPEC,
		cpuExecutionBackend: CpuExecutionBackend.Interpreter },
	{ sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} });
	runtime.boot();
	const { cpu, scheduler, memory } = runtime.machine;
	const folder = mkdtempSync(join(tmpdir(), 'bmsx-software-bios-window-'));
	t.after(() => rmSync(folder, { recursive: true, force: true }));
	const rom = join(folder, 'system.rom'), trace = join(folder, 'trace'), state = join(folder, 'state');
	writeFileSync(rom, romBytes);
	const commands: string[] = [], rows: string[] = [], entered = new Set<number>();
	cpu.setInstructionObserver({ points: [new Set(sites.keys()), new Set(), new Set()], observe(_domain, pc, registers) {
		if (registers.get(0) !== valueInteger(sites.get(pc)!)) return; // boot and other callers also use these ROM bodies
		entered.add(pc);
		assert.equal(cpu.fixedInterruptActive(), false);
		const owner = cpu.activeThread.address, frame = cpu.getFrameDepth() - 1;
		assert.ok((cpu.readThreadFrameWord(owner, frame, FrameField.RegisterBase) & FRAME_WINDOW_MASK) > 0);
		assert.equal(cpu.readThreadFrameWord(owner, frame, FrameField.Function), layout.functions[caller].address);
	} });
	let firstEntry = -1;
	for (let grant = 0; grant < 8192; ++grant) {
		const before = cpu.readFramePc(cpu.getFrameDepth() - 1);
		const budget = before >= codeAddress && before < codeAddress + codeByteCount ? 1 : 31;
		const result = scheduler.runCpuSlice(0, budget, undefined, CpuRunKind.Scheduled);
		commands.push(`E ${budget}`);
		rows.push(`${result} ${budget - cpu.instructionBudgetRemaining} ${memory.ramBusEnd()} ${cpu.activeCartridgeSlot()}`);
		if (result === RunResult.Halted) break;
		if (firstEntry < 0 && entered.size !== 0) {
			firstEntry = commands.length;
			writeFileSync(state, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
		}
	}
	assert.deepEqual(entered, new Set(sites.keys()));
	const values = runtime.readCompletionValues();
	assert.equal(values.length, 3);
	assert.equal(values[0], valueInteger(901));
	assert.equal(valueTag(values[1]), ValueTag.String);
	assert.equal(new StringPool(cpu.memory).bytes(valuePayload(values[1])), 'part:2557');
	assert.equal(valueTag(values[2]), ValueTag.Table);
	commands.push('c');
	rows.push([values.length, ...values.flatMap(value => [valueTag(value), valuePayload(value)])].join(' '));
	const native = nativeConformanceRunner('bmsx_machine_conformance_runner');
	for (const [script, expected] of [[commands, rows], [['X', ...commands.slice(firstEntry)], rows.slice(firstEntry)]] as const) {
		writeFileSync(trace, script.join('\n'));
		assert.deepEqual(execFileSync(native, [rom, trace, state], { encoding: 'utf8' }).trim().split('\n'), expected);
	}
});
