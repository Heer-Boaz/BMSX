import assert from 'node:assert/strict';
import { CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import type { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';

/** Compare the same completed guest work. Keep the original reference offer:
 * granting a whole overrun up front could fund additional GC work. Finish any
 * admitted generated suffix with single-instruction scalar offers instead.
 * Rebase credit only after independently checking all charges and the outcome. */
export function runCpuParity(generated: CPU, reference: CPU, grant: number, depth = 0): RunResult {
	const result = generated.runUntilDepth(depth, grant);
	const consumed = grant - generated.instructionBudgetRemaining;
	let referenceResult = reference.runUntilDepth(depth, grant);
	let referenceConsumed = grant - reference.instructionBudgetRemaining;
	while (referenceConsumed < consumed && referenceResult === RunResult.Yielded) {
		referenceResult = reference.runUntilDepth(depth, 1);
		const step = 1 - reference.instructionBudgetRemaining;
		assert.ok(step > 0, 'scalar completion makes guest progress');
		referenceConsumed += step;
	}
	assert.equal(referenceResult, result, 'execution outcome after the same completed guest work');
	assert.equal(referenceConsumed, consumed, 'every executed guest cycle is charged');
	reference.instructionBudgetRemaining = grant - consumed;
	return result;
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
