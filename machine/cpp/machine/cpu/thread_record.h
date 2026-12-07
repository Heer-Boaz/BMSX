#pragma once

#include "machine/cpu/call_state.h"
#include "machine/cpu/gc_object.h"
#include "machine/cpu/upvalue.h"

namespace bmsx {

class GcHeap;
class BuiltinArgsView;
class BuiltinResults;

enum class ThreadStatus : u32 { New, Running, Normal, Suspended, Dead, Failed };
constexpr size_t THREAD_HEAP_BYTES = 88;
constexpr size_t THREAD_STACK_SLOT_BYTES = sizeof(Value);
constexpr u32 MAX_THREAD_VALUE_SLOTS = MAIN_RAM_SIZE / THREAD_STACK_SLOT_BYTES;
constexpr u32 THREAD_INITIAL_VALUES = 8;
constexpr u32 THREAD_INITIAL_FRAMES = 2;
constexpr u32 THREAD_RECORD_KIND = 4;

enum class ThreadField : u32 {
	Header = 0, Gray = GC_RECORD_LINK, Status = 8, Resumer = 12, Entry = 16, StackTop = 20, StackBlock = 24, StackCapacity = 28,
	FrameCapacity = 32, ProtectedCapacity = 36, ErrorWord = 40, ErrorKind = 44, CallBase = 48, ReturnCount = 52,
	FrameDepth = 56, ProtectedDepth = 60, FrameBlock = 64, ProtectedBlock = 68, OpenHead = 72, OpenThreadsNext = 76,
	// LuaJIT's MULTRES: the end of the open values of the last open producer
	// (call_state.h, CallFrame::setTop), one word per thread, not per frame.
	Multres = 80,
	// The running frame's published position. A suspended frame's position is
	// the link in the frame slot of the activation above it (call_state.h).
	Pc = 84,
};

// Eighteen count bits span the largest control reservation in the RAM bank.
constexpr u32 THREAD_CONTROL_COUNT_MASK = (1u << 18) - 1;

struct ThreadStorageLayout {
	u32 block;
	u32 valueCapacity;
	u32 frameCapacity;
	u32 protectedCapacity;
	u32 frameBlock;
	u32 protectedBlock;

	u32 offset() const { return block & RAM_RECORD_WORD_MASK; }
	u32 valueBytes() const { return valueCapacity * THREAD_STACK_SLOT_BYTES; }
	u32 frameBytes() const { return frameCapacity * FRAME_CONTROL_BYTES; }
	u32 protectedBytes() const { return protectedCapacity * PROTECTED_CALL_BYTES; }
	u32 frameAddress(u32 index) const { return (frameBlock & RAM_RECORD_WORD_MASK) + index * FRAME_CONTROL_BYTES; }
	u32 protectedAddress(u32 index) const { return (protectedBlock & RAM_RECORD_WORD_MASK) + index * PROTECTED_CALL_BYTES; }
	ValueSpan slots(Memory& memory) const {
		return {memory, offset(), valueCapacity};
	}
	// A frame's real slot: below a variadic window's supplied arguments.
	const Value* frameLinkSlot(const Memory& memory, u32 index) const {
		const u32 base = memory.readRamRecordWord(frameAddress(index) + static_cast<u32>(FrameField::StackBase));
		const Value* below = reinterpret_cast<const Value*>(memory.ramData() + offset() + (base - 1u) * THREAD_STACK_SLOT_BYTES);
		return below - static_cast<ptrdiff_t>(bmsx::frameVarargDistance(*below));
	}
	// One past a frame's registers, of `depth` frames ending at `stackTop`: a
	// suspended frame ends below the activation above it, and below that
	// activation's control slots when no CALL word entered it.
	u32 frameEnd(const Memory& memory, u32 index, u32 depth, u32 stackTop) const {
		if (index + 1u == depth) return stackTop;
		const Value* slot = frameLinkSlot(memory, index + 1u);
		const u32 at = static_cast<u32>(slot - reinterpret_cast<const Value*>(memory.ramData() + offset()));
		return (valueHeader(*slot) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED ? at - FRAME_DETACHED_SLOTS : at;
	}
	// The link of a frame: where the frame below it resumes (call_state.h).
	u32 frameResumeIndex(const Memory& memory, u32 index) const { return frameLinkIndex(*frameLinkSlot(memory, index)); }
	// The FRAME_* kind of a frame, from its link.
	u32 frameFlags(const Memory& memory, u32 index) const { return frameLinkFlags(*frameLinkSlot(memory, index)); }
	// 0, or a variadic frame's distance from the slot below its window to its real frame slot.
	u32 frameVarargDistance(const Memory& memory, u32 index) const {
		const u32 base = memory.readRamRecordWord(frameAddress(index) + static_cast<u32>(FrameField::StackBase));
		return bmsx::frameVarargDistance(*reinterpret_cast<const Value*>(memory.ramData() + offset() + (base - 1u) * THREAD_STACK_SLOT_BYTES));
	}
	// A frame's function: the closure in the slot below its window.
	u32 frameClosure(const Memory& memory, u32 index) const {
		const u32 base = memory.readRamRecordWord(frameAddress(index) + static_cast<u32>(FrameField::StackBase));
		return valuePayload(*reinterpret_cast<const Value*>(memory.ramData() + offset() + (base - 1u) * THREAD_STACK_SLOT_BYTES));
	}
};

namespace ThreadRecord {
inline u32 read(const Memory& memory, u32 address, ThreadField field) {
	return memory.readRamRecordWord(address + static_cast<u32>(field));
}
inline u32 count(const Memory& memory, u32 address, ThreadField field) {
	return read(memory, address, field) & THREAD_CONTROL_COUNT_MASK;
}
inline u32 openSlotTop(const Memory& memory, u32 address) {
	const u32 head = read(memory, address, ThreadField::OpenHead);
	return head ? (memory.readRamRecordWord(head + UPVALUE_REF) - (read(memory, address, ThreadField::StackBlock) & RAM_RECORD_WORD_MASK)) / sizeof(Value) + 1u : 0u;
}
inline ThreadStorageLayout storageLayout(const Memory& memory, u32 address) {
	return {
		read(memory, address, ThreadField::StackBlock),
		read(memory, address, ThreadField::StackCapacity),
		count(memory, address, ThreadField::FrameCapacity),
		count(memory, address, ThreadField::ProtectedCapacity),
		read(memory, address, ThreadField::FrameBlock),
		read(memory, address, ThreadField::ProtectedBlock),
	};
}
inline Value error(const Memory& memory, u32 address) {
	return valueFromTag(static_cast<ValueTag>(memory.readRamRecordByte(address + static_cast<u32>(ThreadField::ErrorKind))),
		read(memory, address, ThreadField::ErrorWord));
}
// A frame's position needs its function's code address, which the CPU's
// published images own (CPU::readThreadFramePc).
struct FramePositions {
	const void* owner;
	u32 (*read)(const void* owner, u32 thread, u32 index);
};
void invokeDiagnostic(GcHeap&, FramePositions, BuiltinFunctionId, BuiltinArgsView, BuiltinResults&);
void initialize(GcHeap&, u32 address, u32 valueBlock, u32 frameBlock, u32 entry);
bool resizeStackBacking(GcHeap&, u32 address, u32 capacity);
u32 growControls(GcHeap&, u32 address, ThreadField field, u32 capacity, u32 staged = 0u);
// A return gives a suspended frame its function's registers again
// (CPU::publishCaller), so the stack keeps room for them. The function record
// belongs to the CPU's published images (CPU::closureRegisterCapacity).
struct FrameCapacities {
	const void* owner;
	u32 (*read)(const void* owner, u32 closure);
};
u32 shrinkStack(GcHeap&, u32 address, const ThreadStorageLayout& layout, FrameCapacities);
}

} // namespace bmsx
