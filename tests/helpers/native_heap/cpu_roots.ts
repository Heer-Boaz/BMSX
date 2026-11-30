import { type CPU, CpuRunKind } from '../../../machine/ts/machine/cpu/cpu';
import { isRamStringId } from '../../../machine/ts/machine/cpu/string_pool';
import { GC_ROOT_BANKS_OFFSET, GcRootThreadField, FIRMWARE_IMAGE_BACKING_RAM_STRING_END_OFFSET, firmwareImageBackingOffset } from '../firmware_heap_layout';
import { valueFromTag, type Value } from '../../../machine/ts/machine/cpu/value';
import { BIOS_FAULT_EXPLICIT_ERROR, BIOS_FAULT_INDEX_NAN } from '../bios_fault_reason';
import { GLOBAL_BANK_OFFSET, SYSTEM_GLOBAL_BANK_OFFSET, GlobalBankField, executionImageBindingOffset, EXECUTION_IMAGE_BINDING_STRINGS_OFFSET, type ExecutionDomainId } from '../../../machine/ts/spec/blua32/execution_domain';
import { GcHeap, GcDiagnosticField, GcRootBank, GC_WORK_WORD_CYCLES } from './gc_heap';
import { nativeHeapReference } from './reference';
import { CPU_FIXED_STACK_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { readStockGlobalName, readStockGlobalSlotValue } from '../../../toolchain/ts/firmware/stock_global_bank';

export function chargeCollectionWork(cpu: CPU, work: number): void {
	if (nativeHeapReference(cpu).runKind !== CpuRunKind.Idle) cpu['charge'](GC_WORK_WORD_CYCLES * work);
}

export function assistAllocation(cpu: CPU, root0: Value, root1: Value, root2: Value, growingThread: number, words: number,
	sourceCycles = cpu.instructionBudgetRemaining): number {
	const reference = nativeHeapReference(cpu);
	if (reference.runKind !== CpuRunKind.Idle) {
		if (sourceCycles < GC_WORK_WORD_CYCLES) return 0;
		words = Math.min(words, Math.trunc(sourceCycles / GC_WORK_WORD_CYCLES));
	}
	const work = reference.gc.step(root0, root1, root2, growingThread, false, words);
	chargeCollectionWork(cpu, work);
	return work;
}

export function markRootHead(cpu: CPU, heap: GcHeap): void {
	heap.markString(heap.diagnosticWord(GcDiagnosticField.Mode));
	heap.markString(heap.diagnosticWord(GcDiagnosticField.Index));
	heap.markString(heap.diagnosticWord(GcDiagnosticField.NewIndex));
	heap.markString(heap.diagnosticWord(GcDiagnosticField.Length));
	heap.markString(heap.diagnosticWord(GcDiagnosticField.Error));
	const faults = heap.diagnosticWord(GcDiagnosticField.FaultIds);
	for (let reason = 0; reason <= BIOS_FAULT_INDEX_NAN; ++reason)
		if (reason !== BIOS_FAULT_EXPLICIT_ERROR) heap.markString(cpu.memory.readRamRecordWord(faults + reason * 4));
	heap.markValue(valueFromTag(heap.diagnosticWord(GcDiagnosticField.StringIndexTag), heap.diagnosticWord(GcDiagnosticField.StringIndexWord)));

}

export function rootBankSlots(cpu: CPU, bank: GcRootBank): number {
	const memory = cpu.memory;
	if (bank === GcRootBank.None) return 0;
	if (bank < GcRootBank.SystemConstants) {
		const descriptor = CPU_FIXED_STACK_BASE + (bank === GcRootBank.SystemGlobals ? SYSTEM_GLOBAL_BANK_OFFSET : GLOBAL_BANK_OFFSET);
		return memory.readRamRecordWord(descriptor + GlobalBankField.Count);
	}
	const management = nativeHeapReference(cpu).heapAllocator.managementOffset();
	const backing = firmwareImageBackingOffset(management, (bank - GcRootBank.Cart0Constants) as ExecutionDomainId);
	return memory.readRamRecordWord(backing + FIRMWARE_IMAGE_BACKING_RAM_STRING_END_OFFSET);
}

export function markRootBank(cpu: CPU, heap: GcHeap, bank: GcRootBank, first: number, end: number): void {
	const memory = cpu.memory;
	const descriptor = CPU_FIXED_STACK_BASE + (bank === GcRootBank.SystemGlobals ? SYSTEM_GLOBAL_BANK_OFFSET : GLOBAL_BANK_OFFSET);
	const values = memory.readRamRecordWord(descriptor + GlobalBankField.Values);
	for (let slot = first; slot < end; ++slot) {
		heap.markString(readStockGlobalName(memory, descriptor, slot));
		heap.markValue(readStockGlobalSlotValue(memory, values, slot));
	}
}

export function markLiteralRootBatch(cpu: CPU, heap: GcHeap, bank: GcRootBank, first: number, end: number, amount: number) {
	const binding = executionImageBindingOffset((bank - GcRootBank.Cart0Constants) as ExecutionDomainId);
	const literals = cpu.memory.readRamRecordWord(binding + EXECUTION_IMAGE_BINDING_STRINGS_OFFSET);
	let next = first, marked = 0;
	while (next < end && marked < amount) {
		const id = cpu.memory.readRamRecordWord(literals + 4 * next++);
		if (isRamStringId(id)) {
			heap.markString(id);
			++marked;
		}
	}
	return { next, marked };
}

export function markRootThreads(cpu: CPU, heap: GcHeap): void {
	const roots = nativeHeapReference(cpu).heapAllocator.managementOffset() + GC_ROOT_BANKS_OFFSET;
	for (let field = GcRootThreadField.Root; field <= GcRootThreadField.Monitor; field += 4)
		heap.markThread(cpu.memory.readRamRecordWord(roots + field));
}
