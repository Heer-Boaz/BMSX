#include "machine/cpu/upvalue.h"

#include "common/endian.h"
#include "machine/cpu/gc_heap.h"
#include "machine/cpu/thread_record.h"
#include "machine/memory/memory.h"

namespace bmsx {
u32 Upvalue::capture(GcHeap& heap, u32 thread, u32 slot, bool immutable, u32 closure) {
	auto& memory = heap.memory;
	auto recovery = LuaAllocationRecovery::CurrentOrFresh;
	for (;;) {
		const u32 block = ThreadRecord::read(memory, thread, ThreadField::StackBlock) & RAM_RECORD_WORD_MASK;
		const u32 word = block + slot * sizeof(u32);
		u32 link = thread + static_cast<u32>(ThreadField::OpenHead);
		u32 next = memory.readRamRecordWord(link);
		while (next) {
			const u32 open = memory.readRamRecordWord(next + UPVALUE_WORD_REF);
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
			memory.writeRamRecordWord(cell + UPVALUE_NEXT, next);
			memory.writeRamRecordPair(cell + UPVALUE_WORD_REF, word, block + ThreadRecord::read(memory, thread, ThreadField::StackCapacity) * sizeof(u32) + slot);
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

void Upvalue::unlinkOpen(Memory& memory, u32 cell) {
	const u32 previous = memory.readRamRecordWord(cell - UPVALUE_PREV_LINK_BEFORE);
	const u32 next = memory.readRamRecordWord(cell + UPVALUE_NEXT);
	memory.writeRamRecordWord(previous, next);
	if (next) memory.writeRamRecordWord(next - UPVALUE_PREV_LINK_BEFORE, previous);
}

bool Upvalue::isOpen(const Memory& memory, u32 address) {
	return (memory.readRamRecordByte((address & UPVALUE_ADDRESS_MASK) + UPVALUE_FLAGS) & UPVALUE_OPEN) != 0;
}

void Upvalue::forgetImmutable(Memory& memory, u32 address) {
	const u32 field = (address & UPVALUE_ADDRESS_MASK) + UPVALUE_FLAGS;
	const u8 flags = memory.readRamRecordByte(field);
	if (flags & UPVALUE_IMMUTABLE) memory.writeRamRecordByte(field, flags & ~UPVALUE_IMMUTABLE);
}

void Upvalue::close(GcHeap& heap, u32 address) {
	auto& memory = heap.memory;
	const Value captured = load(memory, address);
	const u32 offset = address & UPVALUE_ADDRESS_MASK;
	auto* record = memory.ramData() + offset;
	record[UPVALUE_FLAGS] &= ~UPVALUE_OPEN;
	record[UPVALUE_VALUE_TAG] = static_cast<u8>(valueTag(captured));
	writeLE32(record + UPVALUE_VALUE_WORD, valuePayload(captured));
	memory.invalidateRamWrite(offset, UPVALUE_VALUE_WORD + 4);
	memory.writeRamRecordPair(offset + UPVALUE_WORD_REF, offset + UPVALUE_VALUE_WORD, offset + UPVALUE_VALUE_TAG);
	if (valueTagHasGcEdge(valueTag(captured))) heap.writeBarrier(offset, UPVALUE_NEXT);
}

void Upvalue::store(GcHeap& heap, u32 address, Value value) {
	auto& memory = heap.memory;
	const u32 cell = address & UPVALUE_ADDRESS_MASK;
	if (!isOpen(memory, cell)) heap.writeClosedValue(cell, value);
	auto* ram = memory.ramData();
	auto* word = ram + readLE32(ram + cell + UPVALUE_WORD_REF);
	auto* tag = ram + readLE32(ram + cell + UPVALUE_TAG_REF);
	writeLE32(word, valuePayload(value));
	*tag = static_cast<u8>(valueTag(value));
	memory.recordPrivateValueWrite(word, tag);
}
} // namespace bmsx
