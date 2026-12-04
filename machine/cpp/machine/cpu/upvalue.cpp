#include "machine/cpu/upvalue.h"

#include "common/endian.h"
#include "machine/cpu/gc_heap.h"
#include "machine/cpu/thread_record.h"
#include "machine/memory/memory.h"

namespace bmsx {
namespace {
struct CapturePorts {
	u32 word;
	u32 tag;
};

CapturePorts openCapturePorts(const Memory& memory, u32 cell, u32 slot) {
	const u32 owner = memory.readRamRecordWord(cell + UPVALUE_OWNER);
	const u32 block = memory.readRamRecordWord(owner + static_cast<u32>(ThreadField::StackBlock)) & RAM_RECORD_WORD_MASK;
	const u32 capacity = memory.readRamRecordWord(owner + static_cast<u32>(ThreadField::StackCapacity));
	return {block + 4u * slot, block + 4u * capacity + slot};
}
}

u32 Upvalue::capture(GcHeap& heap, u32 thread, u32 slot, bool immutable, u32 closure) {
	auto& memory = heap.memory;
	auto recovery = LuaAllocationRecovery::CurrentOrFresh;
	for (;;) {
		u32 link = thread + static_cast<u32>(ThreadField::OpenHead);
		u32 next = memory.readRamRecordWord(link);
		while (next) {
			const u32 open = memory.readRamRecordWord(next + UPVALUE_VALUE_WORD);
			if (open == slot) {
				if (heap.sweepGarbage(next)) memory.writeRamRecordByte(next + GC_COLOR_OFFSET, heap.white());
				return next;
			}
			if (open < slot) break;
			link = next + UPVALUE_NEXT;
			next = memory.readRamRecordWord(link);
		}
		if (const u32 cell = heap.budget.tryAllocateChildObject(UPVALUE_HEAP_BYTES)) {
			const u32 flags = UPVALUE_OPEN | (immutable ? UPVALUE_IMMUTABLE : 0u);
			memory.writeRamRecordPair(cell, UPVALUE_RECORD_KIND | (u32(heap.white()) << 8) | (flags << 16), slot);
			memory.writeRamRecordPair(cell + UPVALUE_OWNER, thread, next);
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

void Upvalue::close(GcHeap& heap, u32 address, Value captured) {
	auto& memory = heap.memory;
	const u32 offset = address & UPVALUE_ADDRESS_MASK;
	auto* record = memory.ramData() + offset;
	record[UPVALUE_FLAGS] &= ~UPVALUE_OPEN;
	record[UPVALUE_VALUE_TAG] = static_cast<u8>(valueTag(captured));
	writeLE32(record + UPVALUE_VALUE_WORD, valuePayload(captured));
	memory.invalidateRamWrite(offset, UPVALUE_VALUE_WORD + 4);
	if (valueTagHasGcEdge(valueTag(captured))) heap.writeBarrier(offset, UPVALUE_NEXT);
}

Value Upvalue::load(const Memory& memory, u32 address) {
	const u32 cell = address & UPVALUE_ADDRESS_MASK;
	const u32 word = memory.readRamRecordWord(cell + UPVALUE_VALUE_WORD);
	if (!isOpen(memory, cell))
		return valueFromTag(static_cast<ValueTag>(memory.readRamRecordByte(cell + UPVALUE_VALUE_TAG)), word);
	const auto ports = openCapturePorts(memory, cell, word);
	return valueFromTag(static_cast<ValueTag>(memory.readRamRecordByte(ports.tag)), memory.readRamRecordWord(ports.word));
}

void Upvalue::store(GcHeap& heap, u32 address, Value value) {
	auto& memory = heap.memory;
	const u32 cell = address & UPVALUE_ADDRESS_MASK;
	CapturePorts ports{cell + UPVALUE_VALUE_WORD, cell + UPVALUE_VALUE_TAG};
	if (isOpen(memory, cell)) {
		ports = openCapturePorts(memory, cell, memory.readRamRecordWord(cell + UPVALUE_VALUE_WORD));
	} else {
		heap.writeClosedValue(cell, value);
	}
	memory.writeRamRecordWord(ports.word, valuePayload(value));
	memory.writeRamRecordByte(ports.tag, static_cast<u8>(valueTag(value)));
}
} // namespace bmsx
