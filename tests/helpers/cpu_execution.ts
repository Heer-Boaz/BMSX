import assert from 'node:assert/strict';
import { CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import type { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';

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
