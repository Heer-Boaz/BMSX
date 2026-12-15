import { readLE32 } from '../../../common/endian';
import { BC_COUNT } from '../../../spec/blua32/bytecode';
import {
	CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, LUA_FAULT_REASON_EXPLICIT_ERROR,
	LUA_FAULT_REASON_OUT_OF_MEMORY,
} from '../../../spec/blua32/cop0';
import { executionDomainBit } from '../../../spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, instructionABC, instructionOp } from '../../../spec/blua32/instruction_format';
import { luaFaultMessageString } from '../../../spec/blua32/machine_strings';
import { encodeFixedValueCount } from '../../../spec/blua32/opcode';
import { ValueTag, type Value } from '../../../spec/blua32/value';
import { RAM_BASE, CART_ROM_BASE } from '../../../spec/bmsx/memory_map';
import { MAPPED_PAGE_BYTE_MASK, MAPPED_PAGE_BYTE_SHIFT } from '../../memory/mapped_page';
import { type CPU, RunSignal, AcceptedInterruptKind } from '../cpu';
import { LUA_OUT_OF_MEMORY_SIGNAL, LuaExecutionError, LuaThrownValueError } from '../errors';
import type { CallFrame } from '../frames/call_state';
import { romFunctionDomain } from '../frames/closure';
import {
	DispatchOp, verifyInstructionWord, type Blua32ExecutionImage,
	type PreparedCode,
} from '../image/execution_image';
import { RunResult } from '../run_result';
import { valueString } from '../values/value';
import type { ValueSlots } from '../values/value_slots';
import { propagatedError, handleProtectedCallError } from './close';
import { finishConcatReturns } from './concat';
import { resumePendingMemoryOperation } from './memory';
import { PendingMemoryKind } from './memory_operation';
import { executeCode } from './opcodes';

/**
 * Prepare one word for dispatch: verify the guest word against its
 * function, then select its dispatch op. Fails when the word's source is
 * no longer backed: unpublished ROM or RAM beyond the bus end.
 */
export function refreshWord(cpu: CPU, image: Blua32ExecutionImage, code: PreparedCode, index: number): boolean {
	const pc = (code.firstPc + index * INSTRUCTION_BYTES) >>> 0;
	const offset = code.sourceByteOffset + index * INSTRUCTION_BYTES;
	if (pc < RAM_BASE || pc >= CART_ROM_BASE) {
		if ((cpu.unpublishedRomMask & executionDomainBit(image.executionDomainId)) !== 0) return false;
	} else {
		if (!cpu.memory.isRamRange(pc, INSTRUCTION_BYTES)) return false;
		cpu.memory.ramWriteWatches().armWord(offset >>> MAPPED_PAGE_BYTE_SHIFT, (offset & MAPPED_PAGE_BYTE_MASK) >>> 2);
	}
	const word = verifyInstructionWord(image, code, readLE32(code.sourceBytes, offset), pc);
	const observed = cpu.instructionObserver?.points[image.executionDomainId + 1];
	code.words[index] = observed?.has(pc)
		? (word & ~0xff) | (instructionOp(word) < BC_COUNT ? DispatchOp.Observe : DispatchOp.ObserveFault)
		: word;
	return true;
}

// A store may have invalidated the CALL while its callee ran. A word no
// longer backed selects zero results; the caller's next fetch takes the fault.
export function refreshCallWord(cpu: CPU, caller: CallFrame, code: PreparedCode, index: number): number {
	if (!refreshWord(cpu, caller.executionImage, code, index)) return instructionABC(0, 0, 0, encodeFixedValueCount(0));
	return code.words[index];
}

// Verification keeps a skipped successor inside the function.
export function skipNextInstruction(frame: CallFrame): void {
	frame.pc = (frame.pc + INSTRUCTION_BYTES) >>> 0;
}

/** ITERN's traversal: `count` results at `destination`; the table and its position lie below. */
export function stepTableIterator(cpu: CPU, registers: ValueSlots, destination: number, count: number): boolean {
	const table = destination - 2, cursor = destination - 1;
	const tag = registers.getTag(table);
	if (registers.getTag(cursor) !== ValueTag.KeyIndex || (tag !== ValueTag.Table && tag !== ValueTag.RomTable)) return false;
	const tables = cpu.gc.tables;
	const position = tag === ValueTag.Table
		? tables.nextStoredEntry(registers.getPayload(table), registers.getPayload(cursor), registers, destination, count > 1)
		: tables.rom.nextStoredEntry(registers.getPayload(table), registers.getPayload(cursor), registers, destination, count > 1);
	const placed = count > 1 && position !== 0 ? 2 : 1;
	if (count > placed) registers.clear(count - placed, destination + placed);
	registers.setEncoded(cursor, ValueTag.KeyIndex, position);
	return true;
}

// The loop borrows the running CallFrame and its ValueSlots as its live window.
// Publish the window together with the PC pair, never between Lua calls.
// Open results can extend the window even when the base is unchanged.
export function publishScalarFrontier(cpu: CPU, frame: CallFrame, pc: number, nextPc: number): void {
	const thread = frame.thread;
	if (frame.stackBase !== thread.base || frame.stackBase + frame.registers.capacity() !== thread.stackTop) {
		thread.enterFrame(frame);
	}
	cpu.currentInstructionPc = pc;
	cpu.lastPc = pc;
	// CALL/RET can exhaust the grant on the boundary between ROMs.
	// Attribute the issuing PC before latching the resumed image.
	cpu.lastExecutionDomainId = pc >= RAM_BASE && pc < CART_ROM_BASE ? cpu.activeExecutionDomainId : romFunctionDomain(pc);
	const image = frame.executionImage;
	if (image !== cpu.activeExecutionImage) cpu.latchActiveExecutionImage(image.executionDomainId, image);
	frame.pc = nextPc;
}

function handleRunLoopError(cpu: CPU, error: unknown): void {
	for (;;) {
		let reason: number, value: Value;
		if (error === LUA_OUT_OF_MEMORY_SIGNAL) {
			reason = LUA_FAULT_REASON_OUT_OF_MEMORY; value = valueString(luaFaultMessageString(reason));
		} else if (error instanceof LuaThrownValueError) {
			reason = LUA_FAULT_REASON_EXPLICIT_ERROR; value = error.value;
		} else if (error instanceof LuaExecutionError) {
			reason = error.reason; value = valueString(luaFaultMessageString(reason));
		} else throw error;
		try {
			if (!handleProtectedCallError(cpu, reason, value)) {
				value = propagatedError(value);
				if (!cpu.returnThreadError(value)) { cpu.enterLuaFaultException(reason, value); return; }
			}
			if (cpu.returnedConcatBase) finishConcatReturns(cpu);
			return;
		} catch (next) { error = next; }
	}
}

// Only an admitted grant may finish a blocked store or start a new word.
function admitGrant(cpu: CPU): RunResult | null {
	const stops = cpu.runSignals & (RunSignal.HardHalted | RunSignal.MemoryBlocked | RunSignal.Returned | RunSignal.WaitingInterrupt);
	if (stops !== 0) {
		cpu.runSignals &= ~RunSignal.Returned;
		return stops === RunSignal.Returned ? RunResult.Returned : RunResult.Halted;
	}
	if (cpu.runSignals & RunSignal.Yield) {
		cpu.runSignals &= ~RunSignal.Yield;
		return RunResult.Yielded;
	}
	if (cpu.instructionBudgetRemaining <= 0) return RunResult.Yielded;
	// Finish any pending atomic remark with the stack published, before issuing guest work.
	cpu.gc.finishFinalMark();
	return null;
}

export function runLoop(cpu: CPU, instructionBudget: number, singleStep: boolean): RunResult {
	cpu.instructionBudgetRemaining = instructionBudget;
	const hook = cpu.executionHook;
	const domainMask = cpu.executionHookDomainMask;
	const preIrqMask = cpu.preMaskableInterruptExecutionHookDomainMask;
	// A coroutine transfer selects another stack within this grant.
	while (cpu.activeThread.currentFrame !== null) {
		try {
			const stop = admitGrant(cpu);
			if (stop !== null) return stop;
			if (cpu.pendingMemory.kind !== PendingMemoryKind.None) {
				resumePendingMemoryOperation(cpu);
				continue;
			}
			const frame = cpu.activeThread.currentFrame!, image = frame.executionImage;
			if (image !== null && cpu.activeExecutionImage !== image) cpu.latchActiveExecutionImage(image.executionDomainId, image);
			const interrupt = cpu.peekPendingInterrupt();
			if (interrupt !== AcceptedInterruptKind.None) {
				if (hook && interrupt === AcceptedInterruptKind.Maskable
					&& (preIrqMask & executionDomainBit(cpu.activeExecutionDomainId)) !== 0
					&& hook(cpu.activeExecutionDomainId, frame.pc)) return RunResult.ExecutionStopped;
				cpu.enterPendingInterrupt();
				continue;
			}
			const pc = frame.pc;
			if (hook && (domainMask & executionDomainBit(cpu.activeExecutionDomainId)) !== 0
				&& hook(cpu.activeExecutionDomainId, pc)) return RunResult.ExecutionStopped;
			if ((pc & (INSTRUCTION_BYTES - 1)) !== 0 || image === null) {
				cpu.enterInstructionFetchException(frame, (pc & (INSTRUCTION_BYTES - 1)) !== 0
					? CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD : CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
				continue;
			}
			executeCode(cpu, frame, frame.code ?? cpu.codeForFrame(frame), pc, singleStep || hook !== null,
				cpu.globalBank, cpu.systemGlobalBank, cpu.instructionObserver);
		} catch (error) {
			handleRunLoopError(cpu, error);
		}
	}
	return RunResult.Halted;
}
