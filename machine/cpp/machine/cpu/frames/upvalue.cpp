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
		const u32 word = ThreadRecord::read(memory, thread, ThreadField::StackBlock) + slot * sizeof(Value);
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
			memory.writeRamRecordPair(cell, UPVALUE_RECORD_KIND | (u32(heap.white()) << 8), 0u);
			memory.writeRamRecordPair(cell + UPVALUE_REF, cell + UPVALUE_VALUE, 0u);
			*reinterpret_cast<Value*>(memory.guestBase() + cell + UPVALUE_VALUE) = value;
			memory.invalidateRamWrite(cell - RAM_BASE + UPVALUE_VALUE, sizeof(Value));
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
	return (memory.readRamRecordByte(address + UPVALUE_FLAGS) & UPVALUE_OPEN) != 0;
}

void Upvalue::close(GcHeap& heap, u32 address) {
	auto& memory = heap.memory;
	const Value captured = load(memory, address);
	auto* record = memory.guestBase() + address;
	record[UPVALUE_FLAGS] &= ~UPVALUE_OPEN;
	*reinterpret_cast<Value*>(record + UPVALUE_VALUE) = captured;
	writeLE32(record + UPVALUE_REF, address + UPVALUE_VALUE);
	memory.invalidateRamWrite(address - RAM_BASE, UPVALUE_RECORD_BYTES);
	if (valueTagHasGcEdge(valueTag(captured))) heap.writeBarrier(address, UPVALUE_NEXT);
}

void Upvalue::store(GcHeap& heap, u32 address, Value value) {
	auto& memory = heap.memory;
	heap.writeUpvalue(address, value);
	u8* guest = memory.guestBase();
	auto* slot = reinterpret_cast<Value*>(guest + readLE32(guest + address + UPVALUE_REF));
	*slot = value;
	memory.recordPrivateValueWrite(slot);
}
} // namespace bmsx
