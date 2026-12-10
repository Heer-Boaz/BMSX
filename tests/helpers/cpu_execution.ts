import { type Value, ValueTag, valueFromTag, valueTag } from '../../machine/ts/spec/blua32/value';
import { advanceGuest, createGuestGrant } from '../../ide/runtime/guest_advance';
import { MAX_CPU_SLICE_CYCLES } from '../../machine/ts/machine/runtime/cpu_executor';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import assert from 'node:assert/strict';
import { CPU, RunResult, type CpuRuntimeState } from '../../machine/ts/machine/cpu/cpu';
import { PendingMemoryKind } from '../../machine/ts/machine/cpu/memory_operation';
import type { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';
import type { CallFrame } from '../../machine/ts/machine/cpu/call_state';
import type { CompiledBlock } from '../../machine/ts/machine/cpu/compiled_block';
import type { Blua32ExecutionImage, PreparedCode } from '../../machine/ts/machine/cpu/execution_image';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BLUA32_FUNCTION_CODE_ADDRESS_OFFSET } from '../../machine/ts/spec/blua32/image_format';
import { CLOSURE_BINDING_FLAGS, type FunctionPrototype, prototypeAddress, readBinding } from '../../machine/ts/machine/cpu/closure';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';

/** The compiled entry installed at pc in the frame's prepared function code. */
export function compiledEntryAt(frame: CallFrame, pc: number): CompiledBlock | null {
	const code = frame.code!;
	return code.compiledBlocks?.entries[(pc - code.firstPc) / INSTRUCTION_BYTES] ?? null;
}

/** The compiled entry at pc in whichever prepared function of the image contains it. */
export function compiledEntryInImage(image: Blua32ExecutionImage, pc: number): CompiledBlock | null {
	for (const code of preparedCodes(image)) {
		if (pc >= code.firstPc && pc < code.endPc) return code.compiledBlocks?.entries[(pc - code.firstPc) / INSTRUCTION_BYTES] ?? null;
	}
	return null;
}

/** A closure's first instruction, read from its function record. */
export function closureCodeAddress(cpu: CPU, closure: number): number {
	return cpu.memory.readMappedU32LE(prototypeAddress(cpu.memory, closure) + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
}

/** A closure's function binding, read from its record (a ROM binding through the image's directory). */
export function closureBinding(cpu: CPU, closure: number, image: Blua32ExecutionImage): FunctionPrototype {
	const binding: FunctionPrototype = { functionAddress: 0, codeAddress: 0, codeByteCount: 0, numParams: 0, maxStack: 0, flags: 0,
		upvalueTableAddress: 0, recordUpvalueCount: 0, executionDomainId: SYSTEM_EXECUTION_DOMAIN_ID };
	readBinding(cpu.memory, closure, cpu.memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS), image.romFunctions, binding);
	return binding;
}

/** Every function code an image has prepared so far, ROM and RAM. */
export function preparedCodes(image: Blua32ExecutionImage): PreparedCode[] {
	const codes: PreparedCode[] = [];
	for (const code of image.romFunctions.prepared) if (code !== null) codes.push(code);
	for (const versions of image.ramCode.values()) codes.push(...versions);
	return codes;
}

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
		hardHalted: state.hardHalted, stringIndexTable: publishedValue(state.stringIndexTable),
		rootThreadAddress: state.rootThreadAddress, activeThreadAddress: state.activeThreadAddress,
		completionThreadAddress: state.completionThreadAddress, completionValues: state.completionValues.map(publishedValue),
		lastExecutionDomainId: state.lastExecutionDomainId, lastPc: state.lastPc,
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

/** Execute an offer chosen by the fixture independently on both CPUs.
 * Use this only when that offer reaches a known common observation point;
 * grant-granularity tests inspect each backend independently. */
export function runFixedOffer(generated: CPU, reference: CPU, grant: number): RunResult {
	const result = generated.run(grant);
	const referenceResult = reference.run(grant);
	assert.equal(referenceResult, result, 'the fixture offer reaches the declared observation point in both backends');
	return result;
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

/** runToFrameCount on a generated and a reference CPU, each with its own budget. */
export function runBothToFrameCount(generated: CPU, reference: CPU, frames: number, budget: number): void {
	assert.equal(runToFrameCount(generated, frames, budget), runToFrameCount(reference, frames, budget),
		'both backends reach the observed frame');
}

/** Run as the scheduled CPU does (CpuExecutionState.runSlice): a completion frame's return ends
 * one run, not the grant, so the caller below continues with what is left of the budget. */
export function runThroughReturns(cpu: CPU, budget: number): RunResult {
	let result = cpu.run(budget);
	while (result === RunResult.Returned && cpu.instructionBudgetRemaining > 0) result = cpu.run(cpu.instructionBudgetRemaining);
	return result;
}

/** A host call run to its return: what an IDE consumer does (SuspendedGuestSession.callClosure). */
export function callGuestClosure(runtime: Runtime, closure: number, args: ReadonlyArray<Value> = []): ReadonlyArray<Value> {
	if (!runtime.admitExternalCpuMutation()) throw new Error('External Lua closure execution requires a settled CPU and device frontier.');
	runtime.history.stop();
	runtime.machine.cpu.beginCompletionCall(closure, args);
	advanceGuest(runtime, createGuestGrant(), MAX_CPU_SLICE_CYCLES);
	return runtime.readCompletionValues();
}
