import { LUA_FAULT_REASON_EXPLICIT_ERROR, LUA_FAULT_REASON_OUT_OF_MEMORY } from '../../../spec/blua32/cop0';
import { executionDomainBit } from '../../../spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../../spec/blua32/instruction_format';
import { luaFaultMessageString } from '../../../spec/blua32/machine_strings';
import { valueFromTag, type Value } from '../../../spec/blua32/value';
import { type CPU, RunSignal, AcceptedInterruptKind } from '../cpu';
import { LUA_OUT_OF_MEMORY_SIGNAL, LuaExecutionError, LuaThrownValueError } from '../errors';
import { frameIsBuiltin, frameVarargWord, type CallFrame } from '../frames/call_state';
import { pcDomain, protoFrameSize, protoNumParams, protoVararg } from '../frames/closure';
import { MAX_THREAD_VALUE_SLOTS } from '../frames/thread_record';
import { RunResult } from '../run_result';
import { valueString } from '../values/value';
import { propagatedError, unwindError } from './close';
import { resumePendingMemoryOperation } from './memory';
import { PendingMemoryKind } from './memory_operation';
import { executeCode } from './opcodes';

// A comparison's JMP is the next word: stepping over it does not take the jump.
export function skipNextInstruction(frame: CallFrame): void {
	frame.pc = (frame.pc + INSTRUCTION_BYTES) >>> 0;
}

// A function entered by CALL runs its bc[0] with its window still the supplied arguments (the
// window's size is NARGS, as RC is in vm_arm.dasc BC_FUNCF/BC_FUNCV). Finish the entry on the
// published frame: grow the stack (vm_growstack_l), move a variadic window above its arguments
// and nil the missing parameters (C++ CPU::completeEntry).
export function completeEntry(cpu: CPU, frame: CallFrame): void {
	const thread = frame.thread, guest = cpu.memory.guestBytes, pc = frame.functionPc;
	const supplied = frame.registers.capacity(), argumentBase = frame.stackBase;
	const capacity = protoFrameSize(guest, pc), numParams = protoNumParams(guest, pc), vararg = protoVararg(guest, pc);
	const stackBase = vararg ? argumentBase + supplied + 1 : argumentBase;
	if (stackBase + capacity > MAX_THREAD_VALUE_SLOTS) throw LUA_OUT_OF_MEMORY_SIGNAL;
	const word = frame.functionWord;
	thread.reserveFrame(stackBase + capacity, valueFromTag(frame.functionTag, word));
	const slots = thread.stackRegisters, copied = Math.min(supplied, numParams);
	if (vararg) {
		slots.setEncoded(stackBase - 1, frameVarargWord(stackBase - argumentBase), word);
		slots.copyRangeTo(slots, stackBase, argumentBase, copied, numParams - copied);
		slots.clear(copied, argumentBase);
	} else slots.clear(numParams - copied, argumentBase + copied);
	frame.bindWindow(stackBase, capacity);
	thread.enterFrame(frame);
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
			if (!unwindError(cpu, reason, value, false)) {
				value = propagatedError(value);
				if (!cpu.returnThreadError(value)) {
					// RFE cannot resume a builtin: the fault is its caller's.
					const thread = cpu.activeThread;
					if (thread.currentFrame !== null && frameIsBuiltin(thread.stackRegisters.getPayload(thread.base - 1))) cpu.leaveFrame(thread);
					cpu.enterLuaFaultException(reason, value);
					return;
				}
			}
			cpu.settle();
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

// lj_dispatch.c lj_dispatch_update: stepping, hooks and observers select the instrumented
// loop, which issues one instruction per admission (C++ CPU::runLoop<Instrumented>).
export function runLoop(cpu: CPU, instructionBudget: number, instrumented: boolean): RunResult {
	cpu.instructionBudgetRemaining = instructionBudget;
	const hook = cpu.executionHook;
	const domainMask = cpu.executionHookDomainMask;
	const preIrqMask = cpu.preMaskableInterruptExecutionHookDomainMask;
	const observer = cpu.observing ? cpu.instructionObserver : null;
	// A coroutine transfer selects another stack within this grant.
	while (cpu.activeThread.currentFrame !== null) {
		try {
			// A builtin's frame on top runs before the next word issues.
			cpu.settle();
			if (cpu.activeThread.currentFrame === null) continue;
			const stop = admitGrant(cpu);
			if (stop !== null) return stop;
			if (cpu.pendingMemory.kind !== PendingMemoryKind.None) {
				resumePendingMemoryOperation(cpu);
				continue;
			}
			const frame = cpu.activeThread.currentFrame!;
			const interrupt = cpu.peekPendingInterrupt();
			if (interrupt !== AcceptedInterruptKind.None) {
				if (hook && interrupt === AcceptedInterruptKind.Maskable
					&& (preIrqMask & executionDomainBit(cpu.activeExecutionDomain())) !== 0
					&& hook(cpu.activeExecutionDomain(), frame.pc)) return RunResult.ExecutionStopped;
				cpu.enterPendingInterrupt();
				continue;
			}
			if (instrumented) {
				const pc = frame.pc, domain = pcDomain(pc);
				if (hook && (domainMask & executionDomainBit(domain)) !== 0 && hook(domain, pc)) return RunResult.ExecutionStopped;
				// lj_dispatch_ins: the observer sees the frame before the word issues.
				if (observer !== null && observer.points[domain + 1].has(pc)) observer.observe(domain, pc, frame.registers);
			}
			executeCode(cpu, frame, instrumented);
		} catch (error) {
			handleRunLoopError(cpu, error);
		}
	}
	return RunResult.Halted;
}
