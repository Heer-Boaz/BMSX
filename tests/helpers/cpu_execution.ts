import { type Value, ValueTag, valueFromTag, valueTag } from '../../machine/ts/spec/blua32/value';
import { advanceGuest, createGuestGrant } from '../../ide/runtime/guest_advance';
import { MAX_CPU_SLICE_CYCLES } from '../../machine/ts/machine/runtime/cpu_executor';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import assert from 'node:assert/strict';
import { CPU, type CpuRuntimeState } from '../../machine/ts/machine/cpu/cpu';
import { RunResult } from '../../machine/ts/machine/cpu/run_result';
import { PendingMemoryKind } from '../../machine/ts/machine/cpu/interpreter/memory_operation';
import { ALL_EXECUTION_DOMAINS_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
/** Test observation, not a canonicalization of CPU registers or checkpoints. */
export function publishedValue(value: Value): Value {
	const tag = valueTag(value);
	return tag <= ValueTag.True ? valueFromTag(tag) : value;
}

/** Read-only observation for fixtures sharing reference identities. Live bank
 * contents and reachable values remain the fixture's explicit assertions.
 * Own-backend checkpoint/replay checks use the complete snapshot instead.
 * This mirrors the C++ samePublishedCpuState contract: allocator placement and
 * recovery work storage are private; pending effects and control latches are observable. */
export function publishedCpuState(state: CpuRuntimeState) {
	const memory = state.pendingMemory;
	return {
		activeExecutionDomainId: state.activeExecutionDomainId,
		programExecutionDomainId: state.programExecutionDomainId,
		executionResidencyMask: state.executionResidencyMask,
		systemGlobalCount: state.systemGlobals.count, globalCount: state.globals.count,
		hardHalted: state.hardHalted,
		rootThreadAddress: state.rootThreadAddress, activeThreadAddress: state.activeThreadAddress,
		completionThreadAddress: state.completionThreadAddress, completionValues: state.completionValues.map(publishedValue),
		waitingForInterrupt: state.waitingForInterrupt,
		interruptEventPending: state.interruptEventPending, memoryWriteBlocked: state.memoryWriteBlocked,
		memoryWriteBlockedAddress: state.memoryWriteBlocked ? state.memoryWriteBlockedAddress : null,
		pendingMemory: memory.kind === PendingMemoryKind.None ? null : { ...memory },
		statusWord: state.statusWord, causeWord: state.causeWord, epcWord: state.epcWord,
		badAddressWord: state.badAddressWord, luaFaultReasonWord: state.luaFaultReasonWord,
		exceptionDomainWord: state.exceptionDomainWord,
		nmiReturnCauseWord: state.nmiReturnCauseWord, nmiReturnEpcWord: state.nmiReturnEpcWord,
		nmiReturnBadAddressWord: state.nmiReturnBadAddressWord,
		nmiReturnLuaFaultReasonWord: state.nmiReturnLuaFaultReasonWord, nmiReturnExceptionDomainWord: state.nmiReturnExceptionDomainWord,
		nonMaskableInterruptPending: state.nonMaskableInterruptPending, yieldRequested: state.yieldRequested,
	};
}

export function assertPublishedCpuState(actual: CpuRuntimeState, expected: CpuRuntimeState, message?: string): void {
	assert.deepEqual(publishedCpuState(actual), publishedCpuState(expected), message);
}

/** Funding is chosen before execution; each CPU carries only its own debt.
 * The fixture names a finite completion or a known whole-work observation. */
export function runFixtureSchedule(cpu: CPU, funding: readonly number[]): { result: RunResult; consumed: number } {
	let credit = 0, consumed = 0, result = RunResult.Yielded;
	for (const offer of funding) {
		const available = offer + credit;
		if (available <= 0) { credit = available; continue; }
		result = cpu.run(available);
		credit = cpu.instructionBudgetRemaining;
		consumed += available - credit;
		if (result !== RunResult.Yielded) break;
	}
	return { result, consumed };
}

// Rewind fixtures must restore RAM before binding the processor latches.
export function captureCpuCheckpoint(cpu: CPU) {
	return { cpu: cpu.captureRuntimeState(), memory: cpu.memory.captureSaveState() };
}

export function restoreCpuCheckpoint(cpu: CPU, checkpoint: ReturnType<typeof captureCpuCheckpoint>): void {
	cpu.memory.restoreSaveState(checkpoint.memory);
	cpu.restoreRuntimeState(checkpoint.cpu);
}


export function allocatedObjectRecords(cpu: CPU): number[] {
	const records: number[] = [];
	cpu.gc.visitObjectRecords(records, (records, address) => { records.push(address); });
	return records;
}

/** The CPU has no stop at a chosen frame; a debugger's hook has. Step one-cycle grants to the
 * first instruction boundary where the active thread has at most `frames` frames. `budget` bounds
 * the whole walk, and the CPU's remaining grant is the unspent part of it afterwards. False when
 * the budget ran out or the CPU stopped first. */
export function runToFrameCount(cpu: CPU, frames: number, budget: number): boolean {
	let credit = budget;
	while (cpu.getFrameDepth() > frames && credit > 0) {
		const result = cpu.run(1);
		credit -= 1 - cpu.instructionBudgetRemaining;
		if (result !== RunResult.Yielded && result !== RunResult.Returned) break;
	}
	cpu.instructionBudgetRemaining = credit;
	return cpu.getFrameDepth() <= frames;
}

/** Run as the scheduled CPU does (CpuExecutionState.runSlice): a completion frame's return ends
 * one run, not the grant, so the caller below continues with what is left of the budget. */
export function runThroughReturns(cpu: CPU, budget: number): RunResult {
	let result = cpu.run(budget);
	while (result === RunResult.Returned && cpu.instructionBudgetRemaining > 0) result = cpu.run(cpu.instructionBudgetRemaining);
	return result;
}

/** A host call run to its return: what an IDE consumer does (SuspendedGuestSession.callClosure). */
export function callGuestClosure(runtime: Runtime, closure: Value, args: ReadonlyArray<Value> = []): ReadonlyArray<Value> {
	if (!runtime.admitExternalCpuMutation()) throw new Error('External Lua closure execution requires a settled CPU and device frontier.');
	runtime.history.stop();
	runtime.machine.cpu.beginCompletionCall(closure, args);
	advanceGuest(runtime, createGuestGrant(), MAX_CPU_SLICE_CYCLES);
	return runtime.readCompletionValues();
}

/** Issues the bc[0] of the function the running frame has just entered: the frame then stands at
 * its first authored word, with its registers. The entry word costs no cycles. */
export function completeEntry(cpu: CPU): void {
	const body = cpu.activeThread.currentFrame!.pc + INSTRUCTION_BYTES;
	cpu.setExecutionHook((_domain, pc) => pc === body, ALL_EXECUTION_DOMAINS_MASK, 0);
	assert.equal(cpu.run(1), RunResult.ExecutionStopped);
	cpu.setExecutionHook(null, 0, 0);
}
