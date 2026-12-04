#include "machine/cpu/upvalue.h"

#include "common/endian.h"
#include "machine/cpu/gc_heap.h"
#include "machine/cpu/thread.h"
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

u32 Upvalue::capture(GcHeap& heap, CallFrame& frame, u32 slot, bool immutable) {
	auto& memory = heap.memory;
	u32 link = frame.controlOffset + static_cast<u32>(FrameField::OpenHead);
	u32 next = memory.readRamRecordWord(link);
	while (next) {
		const u32 open = memory.readRamRecordWord(next + UPVALUE_VALUE_WORD);
		if (open == slot) return next;
		if (open < slot) break;
		link = next + UPVALUE_NEXT;
		next = memory.readRamRecordWord(link);
	}
	// The active frame owns this non-moving list. Allocation can run GC,
	// not guest code that would close a cell or relocate the frame controls.
	const u32 cell = heap.budget.allocateRecord(UPVALUE_HEAP_BYTES, true, 0, 0);
	const u32 flags = UPVALUE_OPEN | (immutable ? UPVALUE_IMMUTABLE : 0u);
	memory.writeRamRecordPair(cell, UPVALUE_RECORD_KIND | (u32(heap.white()) << 8) | (flags << 16), slot);
	memory.writeRamRecordPair(cell + UPVALUE_OWNER, frame.thread->address, next);
	heap.publishObject(cell);
	memory.writeRamRecordWord(link, cell);
	return cell;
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
	writeLE32(record + UPVALUE_OWNER, 0);
	writeLE32(record + UPVALUE_NEXT, 0);
	memory.invalidateRamWrite(offset, UPVALUE_HEAP_BYTES);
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
