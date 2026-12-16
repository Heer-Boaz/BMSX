#include "machine/cpu/frames/upvalue.h"

#include "common/endian.h"
#include "machine/cpu/heap/gc_heap.h"
#include "machine/cpu/frames/thread_record.h"
#include "machine/memory/memory.h"

namespace bmsx {
u32 Upvalue::capture(GcHeap& heap, u32 thread, u32 slot, bool immutable, u32 closure) {
	auto& memory = heap.memory;
	auto recovery = LuaAllocationRecovery::CurrentOrFresh;
	for (;;) {
		const u32 block = ThreadRecord::read(memory, thread, ThreadField::StackBlock) & RAM_RECORD_WORD_MASK;
		const u32 word = block + slot * sizeof(Value);
		u32 link = thread + static_cast<u32>(ThreadField::OpenHead);
		u32 next = memory.readRamRecordWord(link);
		while (next) {
			const u32 open = memory.readRamRecordWord(next + UPVALUE_REF);
			if (open == word) {
				if (heap.sweepGarbage(next)) memory.writeRamRecordByte(next + GC_COLOR_OFFSET, heap.white());
				return next;
			}
			if (open < word) break;
			link = next + UPVALUE_NEXT;
			next = memory.readRamRecordWord(link);
		}
		if (const u32 cell = heap.budget.tryAllocateChildObject(UPVALUE_RECORD_BYTES, UPVALUE_HEAP_BYTES)) {
			const u32 flags = UPVALUE_OPEN | (immutable ? UPVALUE_IMMUTABLE : 0u);
			memory.writeRamRecordPair(cell, UPVALUE_RECORD_KIND | (u32(heap.white()) << 8) | (flags << 16), thread);
			memory.writeRamRecordPair(cell + UPVALUE_REF, word, next);
			memory.writeRamRecordWord(cell - UPVALUE_PREV_LINK_BEFORE, link);
			if (next) memory.writeRamRecordWord(next - UPVALUE_PREV_LINK_BEFORE, cell + UPVALUE_NEXT);
			memory.writeRamRecordWord(link, cell);
			heap.publishObject(cell);
			heap.trackOpenThread(thread);
			return cell;
		}
		// Collection can unlink either neighbour. Only a refused reservation repeats the search.
		recovery = heap.recoverAllocation(recovery, valueClosure(closure));
	}
}

// A closed cell holding `value` from birth: an upvalue that was never a stack slot.
u32 Upvalue::closed(GcHeap& heap, Value value, Value root) {
	auto& memory = heap.memory;
	auto recovery = LuaAllocationRecovery::CurrentOrFresh;
	for (;;) {
		if (const u32 cell = heap.budget.tryAllocateChildObject(UPVALUE_RECORD_BYTES, UPVALUE_HEAP_BYTES)) {
			const u32 offset = cell & UPVALUE_ADDRESS_MASK;
			memory.writeRamRecordPair(cell, UPVALUE_RECORD_KIND | (u32(heap.white()) << 8), 0u);
			memory.writeRamRecordPair(cell + UPVALUE_REF, offset + UPVALUE_VALUE, 0u);
			*reinterpret_cast<Value*>(memory.ramData() + offset + UPVALUE_VALUE) = value;
			memory.invalidateRamWrite(offset + UPVALUE_VALUE, sizeof(Value));
			heap.publishObject(cell);
			return cell;
		}
		recovery = heap.recoverAllocation(recovery, root);
	}
}

void Upvalue::unlinkOpen(Memory& memory, u32 cell) {
	const u32 previous = memory.readRamRecordWord(cell - UPVALUE_PREV_LINK_BEFORE);
	const u32 next = memory.readRamRecordWord(cell + UPVALUE_NEXT);
	memory.writeRamRecordWord(previous, next);
	if (next) memory.writeRamRecordWord(next - UPVALUE_PREV_LINK_BEFORE, previous);
}

bool Upvalue::isOpen(const Memory& memory, u32 address) {
	return (memory.readRamRecordByte((address & UPVALUE_ADDRESS_MASK) + UPVALUE_FLAGS) & UPVALUE_OPEN) != 0;
}

void Upvalue::close(GcHeap& heap, u32 address) {
	auto& memory = heap.memory;
	const Value captured = load(memory, address);
	const u32 offset = address & UPVALUE_ADDRESS_MASK;
	auto* record = memory.ramData() + offset;
	record[UPVALUE_FLAGS] &= ~UPVALUE_OPEN;
	*reinterpret_cast<Value*>(record + UPVALUE_VALUE) = captured;
	writeLE32(record + UPVALUE_REF, offset + UPVALUE_VALUE);
	memory.invalidateRamWrite(offset, UPVALUE_RECORD_BYTES);
	if (valueTagHasGcEdge(valueTag(captured))) heap.writeBarrier(offset, UPVALUE_NEXT);
}

void Upvalue::store(GcHeap& heap, u32 address, Value value) {
	auto& memory = heap.memory;
	const u32 cell = address & UPVALUE_ADDRESS_MASK;
	heap.writeUpvalue(cell, value);
	auto* ram = memory.ramData();
	auto* slot = reinterpret_cast<Value*>(ram + readLE32(ram + cell + UPVALUE_REF));
	*slot = value;
	memory.recordPrivateValueWrite(slot);
}
} // namespace bmsx
