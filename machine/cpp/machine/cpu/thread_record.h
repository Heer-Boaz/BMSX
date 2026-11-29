#pragma once

#include "machine/cpu/call_state.h"

namespace bmsx {


constexpr size_t THREAD_HEAP_BYTES = 80;

enum class ThreadField : u32 {
	StackTop = 20, StackBlock = 24, StackCapacity = 28,
	FrameCapacity = 32,
	FrameDepth = 56, FrameBlock = 64,
};

// Eighteen count bits span the largest control reservation in the RAM bank.
constexpr u32 THREAD_CONTROL_COUNT_MASK = (1u << 18) - 1;

struct ThreadStorageLayout {
	u32 block;
	u32 valueCapacity;
	u32 frameCapacity;
	u32 frameBlock;

	u32 offset() const { return block & RAM_RECORD_WORD_MASK; }
	u32 valueBytes() const { return valueCapacity * THREAD_STACK_SLOT_BYTES; }
	u32 frameBytes() const { return frameCapacity * FRAME_CONTROL_BYTES; }
	u32 frameAddress(u32 index) const { return (frameBlock & RAM_RECORD_WORD_MASK) + index * FRAME_CONTROL_BYTES; }
	ValueSpan slots(Memory& memory, bool wideWindow = false) const {
		const u32 start = offset();
		return {memory, start, start + valueCapacity * static_cast<u32>(sizeof(u32)), valueCapacity,
			wideWindow || valueCapacity > (MAIN_RAM_SIZE - start) / THREAD_STACK_SLOT_BYTES};
	}
};

namespace ThreadRecord {
inline u32 read(const Memory& memory, u32 address, ThreadField field) {
	return memory.readRamRecordWord(address + static_cast<u32>(field));
}
inline u32 count(const Memory& memory, u32 address, ThreadField field) {
	return read(memory, address, field) & THREAD_CONTROL_COUNT_MASK;
}
inline u32 readFrameWord(const Memory& memory, u32 thread, u32 index, FrameField field) {
	const u32 base = read(memory, thread, ThreadField::FrameBlock) & RAM_RECORD_WORD_MASK;
	return memory.readRamRecordWord(base + index * FRAME_CONTROL_BYTES + static_cast<u32>(field));
}
inline ThreadStorageLayout storageLayout(const Memory& memory, u32 address) {
	return {
		read(memory, address, ThreadField::StackBlock),
		read(memory, address, ThreadField::StackCapacity),
		count(memory, address, ThreadField::FrameCapacity),
		read(memory, address, ThreadField::FrameBlock),
	};
}
}

} // namespace bmsx
