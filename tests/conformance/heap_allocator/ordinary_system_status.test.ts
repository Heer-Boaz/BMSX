import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeLE32 } from '../../../machine/ts/common/endian';
import { FrameField } from '../../../machine/ts/machine/cpu/call_state';
import { CpuRunKind, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { ThreadField } from '../../../machine/ts/machine/cpu/thread_record';
import { valueInteger, valuePayload, valueTag } from '../../../machine/ts/machine/cpu/value';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import {
	COP0_CONTEXT, COP0_EPC, COP0_EXEC, COP0_STATUS, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE,
	CPU_STATUS_CART_ENTRY, CPU_STATUS_INHIBIT_RESET, CPU_STATUS_MODE_STACK_MASK,
	CPU_STATUS_RFE_RESTORE_MASK, CPU_STATUS_USER_MODE_CURRENT,
} from '../../../machine/ts/spec/blua32/cop0';
import { BLUA32_CONSTANT_PAYLOAD_OFFSET, BLUA32_CONSTANT_RECORD_SIZE } from '../../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES, RegisterJumpMode, writeInstruction } from '../../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../../machine/ts/spec/blua32/memory_access_kind';
import { BASE_CYCLES, OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { CPU_FIXED_STACK_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { integerConstant } from '../../../toolchain/ts/lua/number';
import type { ProgramConstValueReloc } from '../../../toolchain/ts/lua/compiler/program_object';
import { linkRawTestBlua32Pair, linkRawTestSystemBlua32 } from '../../helpers/blua32';
import { cartridgeSlots } from '../../helpers/cartridge';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

type RawOp = readonly [OpCode, number, number, number];
const rawText = (rows: readonly RawOp[]) => {
	const text = new Uint8Array(rows.length * INSTRUCTION_BYTES);
	for (const [index, row] of rows.entries()) writeInstruction(text, index, ...row);
	return text;
};

test('user Status reads and writes fault even after an indirect jump into System ROM', t => {
	const owner = CPU_FIXED_STACK_BASE - 0x2000, frame = owner + 0x100;
	const constants = [], relocs: ProgramConstValueReloc[] = [];
	const load = (reg: number, value: number): RawOp => {
		const slot = constants.length;
		constants.push(integerConstant(value));
		return [OpCode.LOADK, reg, slot >>> 6, slot & 63];
	};
	const init: RawOp[] = [];
	function seed(address: number, word: number) {
		init.push(load(0, word), load(1, address), [OpCode.STORE_MEM, 0, 1, MemoryAccessKind.Word]);
	}
	for (const [field, word] of [
		[ThreadField.StackTop, 8], [ThreadField.StackBlock, owner + 0x200], [ThreadField.StackCapacity, 32],
		[ThreadField.FrameDepth, 1], [ThreadField.FrameCapacity, 3], [ThreadField.FrameBlock, frame],
	]) seed(owner + field, word);
	seed(frame + FrameField.StackCapacity, 8);
	relocs.push({ constIndex: constants.length, kind: 'function_addr', protoIndex: 1 });
	seed(frame + FrameField.Function, 0);
	relocs.push({ constIndex: constants.length, kind: 'text_addr', protoIndex: 1 });
	seed(frame + FrameField.Pc, 0);
	init.push(load(0, owner), [OpCode.MTC0, 0, COP0_CONTEXT, 0], [OpCode.RET, 0, 1, 0]);

	const cartSlot = constants.length;
	const launch: RawOp[] = [load(0, 0), [OpCode.MTC0, 0, COP0_EXEC, 0], [OpCode.RET, 0, 1, 0]];
	// Populate both history levels using the real supervisor Status write,
	// then use architectural EPC/RFE to resume past each forbidden Cart access.
	const parkedStatus = (CPU_STATUS_USER_MODE_CURRENT << 4) | (CPU_STATUS_CART_ENTRY << 2);
	const userStatus = (parkedStatus & ~CPU_STATUS_RFE_RESTORE_MASK) | (parkedStatus >>> 2);
	const fault: RawOp[] = [
		load(0, parkedStatus), [OpCode.MTC0, 0, COP0_STATUS, 0],
		[OpCode.MFC0, 0, COP0_EPC, 0], [OpCode.KSMI, 1, 0, INSTRUCTION_BYTES],
		[OpCode.ADD, 0, 0, 1], [OpCode.MTC0, 0, COP0_EPC, 0], [OpCode.RFE, 0, 0, 0],
	];
	const edit: RawOp[] = [
		[OpCode.MFC0, 0, COP0_STATUS, 0], [OpCode.MTC0, 2, COP0_STATUS, 0],
		[OpCode.MFC0, 1, COP0_STATUS, 0], [OpCode.K1, 2, 0, 0],
		[OpCode.MTC0, 2, COP0_STATUS, 0], [OpCode.MFC0, 2, COP0_STATUS, 0],
		[OpCode.JREG, 7, 0, RegisterJumpMode.Jump],
	];
	let firstWord = 0;
	const functions = [init, launch, fault, edit].map(rows => {
		const span = { firstWord, wordCount: rows.length, maxStack: 8 };
		firstWord += rows.length;
		return span;
	});
	const system = linkRawTestSystemBlua32({
		text: rawText([...init, ...launch, ...fault, ...edit]), constants, constValueRelocs: relocs,
		functions, exceptionFunctionIndex: 2, verifiedControlFlow: true,
	});
	const editPc = system.image.functions[3].codeAddress;
	const guard = 37;
	const cart: RawOp[] = [
		[OpCode.LOADK, 2, 0, 0], [OpCode.KSMI, 3, 0, guard],
		[OpCode.MFC0, 3, COP0_STATUS, 0], [OpCode.MTC0, 2, COP0_STATUS, 0],
		[OpCode.LOADK, 6, 0, 1], [OpCode.JREG, 6, 7, RegisterJumpMode.Link], [OpCode.RET, 0, 5, 0],
	];
	const pair = linkRawTestBlua32Pair(system, {
		text: rawText(cart), constants: [CPU_STATUS_INHIBIT_RESET, editPc].map(integerConstant),
		functions: [{ firstWord: 0, wordCount: cart.length, maxStack: 8 }], verifiedControlFlow: true,
	});
	writeLE32(pair.systemRomBytes, pair.systemImage.header.constantTableAddress
		+ cartSlot * BLUA32_CONSTANT_RECORD_SIZE + BLUA32_CONSTANT_PAYLOAD_OFFSET, pair.cartImage.functions[0].address);
	const runtime = new Runtime({
		systemRomBytes: pair.systemRomBytes, cartridgeSlots: cartridgeSlots(pair.cartRomBytes), machineModel: PSX_MACHINE_SPEC,
	}, { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} });
	runtime.boot();
	const { cpu, memory, scheduler } = runtime.machine;
	const commands: string[] = [], expected: string[] = [];
	function step(state = RunResult.Yielded) {
		const result = scheduler.runCpuSlice(0, 1, undefined, CpuRunKind.Scheduled);
		assert.equal(result, state);
		const charged = 1 - cpu.instructionBudgetRemaining;
		commands.push('E 1');
		expected.push([result, charged, memory.ramBusEnd(), cpu.activeCartridgeSlot()].join(' '));
		return charged;
	}
	for (let i = 0; i < init.length + launch.length && cpu.activeCartridgeSlot() !== 0; ++i) step();
	assert.equal(cpu.activeCartridgeSlot(), 0);
	assert.ok(cpu.isUserMode());
	const cartPc = pair.cartImage.functions[0].codeAddress;
	step(); step();
	for (const [index, op] of [[2, OpCode.MFC0], [3, OpCode.MTC0]] as const) {
		const pc = cartPc + index * INSTRUCTION_BYTES;
		const before = cpu.captureRuntimeState().statusWord;
		assert.equal(cpu.readFramePc(0), pc);
		assert.equal(step(), BASE_CYCLES[op]);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		assert.equal(cpu.readEpcWord(), pc);
		assert.equal(cpu.isUserMode(), false);
		assert.equal(cpu.captureRuntimeState().statusWord, (before << 2) & CPU_STATUS_MODE_STACK_MASK,
			'exception entry, not the Cart write, advances the mode stack');
		commands.push('Z');
		expected.push(`${CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE} 0 ${pc}`);
		for (const _instruction of fault) step();
		assert.equal(cpu.readFramePc(0), pc + INSTRUCTION_BYTES);
		assert.equal(cpu.captureRuntimeState().statusWord, userStatus);
		assert.equal(cpu.readFrameRegister(0, 3), valueInteger(guard), 'denied MFC0 did not change the destination');
	}
	step();
	assert.equal(step(), BASE_CYCLES[OpCode.JREG]);
	assert.equal(cpu.readFramePc(0), editPc);
	for (const [index, [op]] of edit.entries()) {
		const pc = editPc + index * INSTRUCTION_BYTES;
		assert.equal(cpu.readFramePc(0), pc);
		assert.equal(step(), BASE_CYCLES[op]);
		if (op === OpCode.MFC0 || op === OpCode.MTC0) {
			assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
			assert.equal(cpu.readEpcWord(), pc);
			commands.push('Z');
			expected.push(`${CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE} 0 ${pc}`);
			for (const _instruction of fault) step();
		}
		assert.ok(cpu.isUserMode());
		assert.equal(cpu.systemResetInhibited(), false);
	}
	assert.equal(cpu.readFramePc(0), cartPc + 6 * INSTRUCTION_BYTES);
	const values = [0, 1, 2, 3].map(slot => cpu.readFrameRegister(0, slot));
	assert.equal(values[2], valueInteger(1));
	assert.equal(values[3], valueInteger(guard));
	step(RunResult.Halted);
	assert.deepEqual(runtime.readCompletionValues(), values);
	commands.push('c');
	expected.push([values.length, ...values.flatMap(value => [valueTag(value), valuePayload(value)])].join(' '));

	const dir = mkdtempSync(join(tmpdir(), 'bmsx-ordinary-system-status-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const systemPath = join(dir, 'system.rom'), cartPath = join(dir, 'cart.rom'), trace = join(dir, 'trace');
	writeFileSync(systemPath, pair.systemRomBytes);
	writeFileSync(cartPath, pair.cartRomBytes);
	writeFileSync(trace, commands.join('\n'));
	const native = nativeConformanceRunner('bmsx_machine_conformance_runner');
	assert.deepEqual(execFileSync(native, [systemPath, trace, '-', cartPath], { encoding: 'utf8' }).trimEnd().split('\n'), expected);
});
