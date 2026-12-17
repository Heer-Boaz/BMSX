#pragma once

#include "machine/cpu/builtins/builtin_values.h"
#include "machine/cpu/frames/call_state.h"
#include "machine/cpu/heap/gc_object.h"
#include "machine/cpu/frames/upvalue.h"

namespace bmsx {

class GcHeap;

enum class ThreadStatus : u32 { New, Running, Normal, Suspended, Dead, Failed };
constexpr size_t THREAD_HEAP_BYTES = 84;
constexpr size_t THREAD_STACK_SLOT_BYTES = sizeof(Value);
constexpr u32 MAX_THREAD_VALUE_SLOTS = MAIN_RAM_SIZE / THREAD_STACK_SLOT_BYTES;
constexpr u32 THREAD_INITIAL_VALUES = 8;
constexpr u32 THREAD_RECORD_KIND = 4;

enum class ThreadField : u32 {
	Header = 0, Gray = GC_RECORD_LINK, Status = 8, Resumer = 12, Entry = 16, StackTop = 20, StackBlock = 24, StackCapacity = 28,
	// The running frame's base: LuaJIT's L->base (lj_obj.h lua_State). No
	// frame stores its own; a frame below is found from the link of the one
	// above it (FrameCursor).
	Base = 32,
	ProtectedCapacity = 36, ErrorWord = 40, ErrorKind = 44, CallBase = 48, ReturnCount = 52,
	ProtectedDepth = 56,
	// The running frame's published position. A suspended frame's position is
	// the link in the frame slot of the activation above it (call_state.h).
	Pc = 60,
	ProtectedBlock = 64, OpenHead = 68, OpenThreadsNext = 72,
	// LuaJIT's MULTRES: the count of the open values of the last open producer
	// (thread.h, CallFrame::setMultres), one word per thread, not per frame.
	Multres = 76,
	// The tag of Entry: a coroutine's function is a Closure or a RomFunction.
	EntryTag = 80,
};

// Eighteen count bits span the largest control reservation in the RAM bank.
constexpr u32 THREAD_CONTROL_COUNT_MASK = (1u << 18) - 1;

struct ThreadStorageLayout {
	u32 block;
	u32 valueCapacity;
	u32 protectedCapacity;
	u32 protectedBlock;

	u32 offset() const { return block & RAM_RECORD_WORD_MASK; }
	u32 valueBytes() const { return valueCapacity * THREAD_STACK_SLOT_BYTES; }
	u32 protectedBytes() const { return protectedCapacity * PROTECTED_CALL_BYTES; }
	u32 protectedAddress(u32 index) const { return (protectedBlock & RAM_RECORD_WORD_MASK) + index * PROTECTED_CALL_BYTES; }
	ValueSpan slots(Memory& memory) const {
		return {memory, offset(), valueCapacity};
	}
};

// One frame of a thread that is read from its stack alone, and the step to
// the frame below it. LuaJIT walks the same way (lj_frame.h frame_prevl:
// the caller's base is the callee's frame slot minus the A operand of the
// caller's CALL word; frame_prevd for a frame with a stored distance). A
// frame that a CALL word entered finds its caller's base from the call
// register in its link. A detached frame keeps the distance to its caller's
// base in its link (frame_prevd).
// A walk starts at the running frame (ThreadField::Base, StackTop) and ends
// at the thread's first frame, whose detached link has distance 0: one
// step further the cursor's base is 0, which no frame has. No count is kept
// (LuaJIT's lj_debug_frame walks to the stack bottom the same way). Reading
// frame `index` is a walk: a loop over all frames advances one cursor.
struct FrameCursor {
	const Memory* memory;
	const Value* stack;
	u32 base;
	// One past the frame's registers: StackTop for the running frame, else the
	// frame slot of the activation above it, or the lowest control slot of a
	// detached one.
	u32 end;

	static FrameCursor running(const Memory& memory, u32 stackOffset, u32 base, u32 stackTop) {
		return {&memory, reinterpret_cast<const Value*>(memory.ramData() + stackOffset), base, stackTop};
	}
	// 0, or a variadic window's distance from the slot below it to its real frame slot.
	u32 varargDistance() const { return frameVarargDistance(stack[base - 1u]); }
	// The frame's real slot: below a variadic window's supplied arguments.
	u32 linkIndex() const { return base - 1u - varargDistance(); }
	const Value* linkSlot() const { return stack + linkIndex(); }
	// The frame's function: the value in the slot below its window, without the link.
	Value function() const { return frameSlotFunction(stack[base - 1u]); }
	// The function's bc[0]. A builtin has no code: 0.
	u32 code() const {
		const Value fn = function();
		return valueIsBuiltinFunction(fn) ? 0u : functionPc(*memory, fn);
	}
	u32 captureCount() const {
		const Value fn = function();
		return valueIsBuiltinFunction(fn) ? 0u : functionCaptureCount(*memory, valueTag(fn), valuePayload(fn));
	}
	// The FRAME_* kind, from the link.
	u32 flags() const { return frameLinkFlags(*linkSlot()); }
	void toCaller() {
		const u32 slot = linkIndex();
		const Value link = stack[slot];
		if ((valueHeader(link) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED) {
			end = slot - FRAME_DETACHED_SLOTS;
			const u32 delta = frameLinkDelta(link);
			base = delta ? slot - delta : 0u;
		} else {
			end = slot;
			// frame_prevd for a pcall target, frame_prevl (the CALL word's A) otherwise.
			base = (valueHeader(link) & FRAME_TYPE_MASK) == FRAME_TYPE_PROTECTED ? slot + 1u - frameLinkDelta(link)
				: slot - instructionA(frameInstruction(*memory, link));
		}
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
		count(memory, address, ThreadField::ProtectedCapacity),
		read(memory, address, ThreadField::ProtectedBlock),
	};
}
// A cursor starting at the running frame (base zero for an empty thread).
inline FrameCursor runningFrame(const Memory& memory, u32 address) {
	return FrameCursor::running(memory, read(memory, address, ThreadField::StackBlock) & RAM_RECORD_WORD_MASK,
		read(memory, address, ThreadField::Base), read(memory, address, ThreadField::StackTop));
}
// Every frame of a thread, from the running one down.
template<typename Visit> void forEachFrame(const Memory& memory, u32 address, Visit&& visit) {
	for (FrameCursor frame = runningFrame(memory, address); frame.base != 0u; frame.toCaller()) visit(frame);
}
inline bool hasFrameKind(const Memory& memory, u32 address, u32 mask) {
	for (FrameCursor frame = runningFrame(memory, address); frame.base; frame.toCaller())
		if (frame.flags() & mask) return true;
	return false;
}
// How many frames a thread has: a walk, for the debugger readers.
inline u32 frameCount(const Memory& memory, u32 address) {
	u32 frames = 0u;
	forEachFrame(memory, address, [&](const FrameCursor&) { ++frames; });
	return frames;
}
// Frame `index` of `depth`, counted from the thread's first frame.
inline FrameCursor frameAt(const Memory& memory, u32 address, u32 index, u32 depth) {
	FrameCursor frame = runningFrame(memory, address);
	for (u32 above = depth - 1u; above > index; --above) frame.toCaller();
	return frame;
}
// A new coroutine's function, nil once it runs.
inline Value entry(const Memory& memory, u32 address) {
	return valueFromTag(static_cast<ValueTag>(read(memory, address, ThreadField::EntryTag)), read(memory, address, ThreadField::Entry));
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
void initialize(GcHeap&, u32 address, u32 valueBlock, Value entry);
bool resizeStackBacking(GcHeap&, u32 address, u32 capacity);
// The protected-call records: the only control block a thread still has.
u32 growProtected(GcHeap&, u32 address, u32 capacity);
// A return gives a suspended frame its function's registers again
// (CPU::publishCaller), so the stack keeps room for its framesize.
u32 shrinkStack(GcHeap&, u32 address, const ThreadStorageLayout& layout);
}

} // namespace bmsx
