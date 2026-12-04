import assert from 'node:assert/strict';
import { AllocationRecovery, CPU, PendingAllocationKind, RunResult, type CpuRuntimeState } from '../../machine/ts/machine/cpu/cpu';
import { PendingMemoryKind } from '../../machine/ts/machine/cpu/memory_operation';
import { type Value, ValueTag, valueFromTag, valueTag } from '../../machine/ts/machine/cpu/value';
import type { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';

/** Test observation, not a canonicalization of CPU registers or checkpoints. */
export function publishedValue(value: Value): Value {
	const tag = valueTag(value);
	return tag <= ValueTag.True ? valueFromTag(tag) : value;
}

/** Read-only observation for fixtures sharing reference identities. Live bank
 * contents and reachable values remain the fixture's explicit assertions.
 * Own-backend checkpoint/replay checks use the complete snapshot instead.
 * This mirrors the C++ samePublishedCpuState contract: allocator placement and
 * recovery/rebuild work storage are private, while retained effects, control
 * latches and charged string/concat progress remain observable here. */
export function publishedCpuState(state: CpuRuntimeState) {
	const memory = state.pendingMemory, strings = state.stringComparison, concat = state.concat;
	const rebuild = state.rebuild, allocation = state.pendingAllocation;
	return {
		executionCartridgeSlot: state.executionCartridgeSlot,
		programExecutionDomainId: state.programExecutionDomainId,
		executionResidencyMask: state.executionResidencyMask,
		systemGlobalCount: state.systemGlobals.count, globalCount: state.globals.count,
		hardHalted: state.hardHalted, stringIndexTable: publishedValue(state.stringIndexTable),
		rootThreadAddress: state.rootThreadAddress, activeThreadAddress: state.activeThreadAddress,
		completionThreadAddress: state.completionThreadAddress, completionValues: state.completionValues.map(publishedValue),
		lastExecutionDomainId: state.lastExecutionDomainId, lastPc: state.lastPc,
		haltedUntilIrqFrameDepth: state.haltedUntilIrqFrameDepth, haltedUntilIrqThreadAddress: state.haltedUntilIrqThreadAddress,
		interruptEventPending: state.interruptEventPending, memoryWriteBlocked: state.memoryWriteBlocked,
		memoryWriteBlockedAddress: state.memoryWriteBlocked ? state.memoryWriteBlockedAddress : null,
		pendingMemory: memory.kind === PendingMemoryKind.None ? null : { ...memory },
		stringComparison: strings.remaining === 0 ? null : { ...strings },
		concat: concat === null || (concat.length === 0 && concat.registersLeft === 0) ? null : {
			length: concat.length, instructionPc: concat.instructionPc, destination: concat.destination,
			source: concat.source, offset: concat.offset, hash: concat.hash,
			nextRegister: concat.nextRegister, registersLeft: concat.registersLeft, bytes: concat.bytes,
			sourceCount: concat.values.length, values: concat.values.slice(concat.source).map(publishedValue), lengths: concat.lengths.slice(concat.source),
		},
		rebuild: rebuild === null || rebuild.record === 0 ? null : {
			record: rebuild.record, key: publishedValue(rebuild.key), value: publishedValue(rebuild.value), result: rebuild.result,
			destination: rebuild.destination, wanted: rebuild.wanted, instructionPc: rebuild.instructionPc,
		},
		pendingAllocation: allocation === null || allocation.recovery === AllocationRecovery.None ? null : {
			instructionPc: allocation.instructionPc, lastPc: allocation.lastPc, nextPc: allocation.nextPc,
			...(allocation.kind === PendingAllocationKind.TableAssignment ? {
				kind: allocation.kind, receiver: allocation.receiver, key: publishedValue(allocation.key), value: publishedValue(allocation.value),
			} : {
				kind: allocation.kind, destination: allocation.destination, arraySize: allocation.arraySize, hashSize: allocation.hashSize,
			}),
		},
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

/** Execute an offer chosen by the fixture independently on both CPUs.
 * Use this only when that offer reaches a known common observation point;
 * grant-granularity tests inspect each backend independently. */
export function runFixedOffer(generated: CPU, reference: CPU, grant: number, depth = 0): RunResult {
	const result = generated.runUntilDepth(depth, grant);
	const referenceResult = reference.runUntilDepth(depth, grant);
	assert.equal(referenceResult, result, 'the fixture offer reaches the declared observation point in both backends');
	return result;
}

/** Funding is chosen before execution; each CPU carries only its own debt.
 * The fixture names a finite completion or a known whole-work observation. */
export function runFixtureSchedule(cpu: CPU, funding: readonly number[], depth = 0): { result: RunResult; consumed: number } {
	let credit = 0, consumed = 0, result = RunResult.Yielded;
	for (const offer of funding) {
		const available = offer + credit;
		if (available <= 0) { credit = available; continue; }
		result = cpu.runUntilDepth(depth, available);
		credit = cpu.instructionBudgetRemaining;
		consumed += available - credit;
		if (result !== RunResult.Yielded) break;
	}
	return { result, consumed };
}

/** Generated regions store and read registers through the `s` and `p` aliases. */
type GeneratedRegisterBank = ValueSlots & { s: ValueSlots['setEncoded']; p: ValueSlots['getPayload'] };

/** Observe every register store, whether host code or a generated region makes it. */
export function observeRegisterStores(registers: ValueSlots, observe: (index: number) => void): void {
	const bank = registers as GeneratedRegisterBank, store = bank.setEncoded.bind(bank);
	bank.setEncoded = bank.s = (index, tag, word) => { observe(index); store(index, tag, word); };
}

/** Observe every register payload read, whether host code or a generated region makes it. */
export function observeRegisterPayloadReads(registers: ValueSlots, observe: (index: number) => void): void {
	const bank = registers as GeneratedRegisterBank, read = bank.getPayload.bind(bank);
	bank.getPayload = bank.p = index => { observe(index); return read(index); };
}

// A restored CPU can dereference records and interned strings immediately.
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
