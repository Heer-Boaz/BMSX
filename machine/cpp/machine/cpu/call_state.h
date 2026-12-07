#pragma once

#include <algorithm>
#include <cstdint>
#include <array>

#include "common/primitives.h"
#include "machine/cpu/closure.h"
#include "machine/cpu/value_slots.h"
#include "machine/memory/memory.h"
#include "spec/blua32/execution_domain.h"
#include "spec/blua32/opcode.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {

struct Blua32ExecutionImage;
struct PreparedCode;
struct NativeBlockExitSite;
struct Thread;

enum class ProtectedCallKind : uint8_t {
	PCall,
	XPCallBody,
	XPCallHandler,
	CloseJump,
	CloseUnwind,
	CloseThread,
	ClosingSlot,
};

enum class ProtectedField : u32 { Flags = 0, Caller = 4, Base = 8, Wanted = 12, ValueWord = 16 };
constexpr u32 PROTECTED_CALL_BYTES = 20;
// Low byte: call kind and, only while running an xpcall handler, its nesting depth.
constexpr u32 PROTECTED_HANDLER_SHIFT = 3u;
constexpr u32 PROTECTED_CALL_KIND_MASK = (1u << PROTECTED_HANDLER_SHIFT) - 1u;
constexpr u32 MAX_MESSAGE_HANDLER_DEPTH = 0xffu >> PROTECTED_HANDLER_SHIFT;
constexpr u32 PROTECTED_CALL_PARENT = 1u << 8;
constexpr u32 PROTECTED_VALUE_TAG_SHIFT = 9;

// A frame's function is not a control word: it is the closure in the frame
// slot below its window (CallFrame::closureAddress), as LuaJIT's frame_func
// reads base-1 (lj_frame.h). A CALL refuses a frame slot that is an open
// capture (Thread::capturesFrameSlot), so guest code cannot store to a live
// frame slot.
// Nor is its position: the running frame's is ThreadField::Pc, a suspended
// frame's is the link of the activation above it (CPU::framePc).
// A frame's call site is the word before its caller's position (LuaJIT reads
// the CALL at PC-4, BC_RET in vm_arm.dasc), or that position itself for an
// exception frame (the interrupted instruction). CPU::readFrameCallSitePc.
// How an activation was entered, where its results go and which MULTRES it
// interrupted are in its frame link and the slots below it (FRAME_TYPE_*).
enum class FrameField : u32 { StackBase = 0 };
constexpr u32 FRAME_CONTROL_BYTES = 4;
// A live frame slot is its function's closure Value with a link in the header
// bits above the tag byte: two type bits, the slot's register in the
// caller's window (the A operand of the caller's CALL word; 0 for a frame
// that no CALL word entered) and the caller's resume position as a word index
// inside the caller's function. LuaJIT keeps the caller's absolute PC in the
// frame slot and reads A from the instruction before it (lj_frame.h
// frame_pc, frame_prevl). A guest code address does not fit beside the tag,
// so the link carries both facts itself: the compiler and the image verifier
// bound a function to MAX_FUNCTION_INSTRUCTIONS, which the index field
// holds. Leaving the frame turns the slot back into the plain closure before
// a result can be placed on it.
constexpr u32 FRAME_LINK_SHIFT = 8u, FRAME_LINK_SLOT_SHIFT = 10u, FRAME_LINK_INDEX_SHIFT = 18u;
static_assert(MAX_FUNCTION_INSTRUCTIONS == 1u << (32u - FRAME_LINK_INDEX_SHIFT));
static_assert(MAX_FUNCTION_SLOTS <= 1u << (FRAME_LINK_INDEX_SHIFT - FRAME_LINK_SLOT_SHIFT));
constexpr Value frameSlotValue(u32 closure, u32 callSlot, u32 resumeIndex) {
	return (static_cast<Value>((resumeIndex << FRAME_LINK_INDEX_SHIFT) | (callSlot << FRAME_LINK_SLOT_SHIFT) | static_cast<u32>(ValueTag::Closure)) << VALUE_HEADER_SHIFT) | closure;
}
constexpr u32 frameLinkIndex(Value slot) { return valueHeader(slot) >> FRAME_LINK_INDEX_SHIFT; }
constexpr u32 frameLinkRegister(Value slot) { return (valueHeader(slot) >> FRAME_LINK_SLOT_SHIFT) & 0xffu; }
// The same frame resuming its caller elsewhere: type, register and kind stay.
constexpr Value frameSlotWithResume(Value slot, u32 resumeIndex) {
	const u32 header = (valueHeader(slot) & ((1u << FRAME_LINK_INDEX_SHIFT) - 1u)) | (resumeIndex << FRAME_LINK_INDEX_SHIFT);
	return (static_cast<Value>(header) << VALUE_HEADER_SHIFT) | valuePayload(slot);
}
// The same link under another closure (a hot-reloaded function).
constexpr Value frameSlotWithClosure(Value slot, u32 closure) { return (slot & ~static_cast<Value>(0xffffffffu)) | closure; }
// A variadic window is relocated above its supplied arguments. The slot
// directly below it is a copy of the function with type Varg and the distance
// down to the frame's real slot, which lies below the arguments and carries
// the link (LuaJIT BC_IFUNCV stores `delta + FRAME_VARG` on the upper slot
// and BC_RETV2_Z walks down by it, vm_arm.dasc). The extras lie between: a
// frame stores neither their base nor their count. The distance takes every
// bit above the type: a call can supply more arguments than a window holds.
constexpr u32 FRAME_TYPE_MASK = 3u << FRAME_LINK_SHIFT;
constexpr u32 FRAME_TYPE_VARG = 1u << FRAME_LINK_SHIFT;
// The frame on a callee register is the target of a protected call (LuaJIT
// FRAME_PCALL, lj_frame.h). The register below its frame slot held pcall or
// one of its arguments and is dead: it keeps the index of the frame's
// protected record as an Integer (LuaJIT's pcall frame keeps its delta there).
// A CALL is never between an open producer and its consumer, so this frame
// saves no MULTRES.
constexpr u32 FRAME_TYPE_PROTECTED = 2u << FRAME_LINK_SHIFT;
// No CALL word entered the activation: a thread's first frame, a host or
// exception entry and every implicit invocation. LuaJIT builds a
// continuation frame for a metamethod, one slot [cont|PC] below the frame
// slot, and its continuation reads the destination from the caller's
// instruction (lj_meta.c mmcall, vm_arm.dasc ->cont_ra). A BMSX receiver is
// a placement, not a code address, and a slot holds one 32-bit payload, so a
// detached frame reserves FRAME_DETACHED_SLOTS Integer slots at the old top,
// below its frame slot (FrameControlSlot). Its link carries the FRAME_* kind
// in place of a call register.
constexpr u32 FRAME_TYPE_DETACHED = 3u << FRAME_LINK_SHIFT;
constexpr u32 FRAME_DETACHED_SLOTS = 3u;
// Slots below a detached frame's slot, as distances down from it.
namespace FrameControlSlot {
// The receiver's base, or the protected record index of a protected target
// (FRAME_PROTECTED: its receiver is the record's).
constexpr ptrdiff_t ReceiverBase = 3;
constexpr ptrdiff_t ReceiverWord = 2;
// The MULTRES the activation interrupted, put back when it is left: such an
// activation can start between an open producer and its consumer (a closing
// JMP runs __close between VARARG/CALL and RET B=0; Lua 5.5 keeps that count
// in the CallInfo across luaF_close, OP_RETURN ci->u2.nres).
constexpr ptrdiff_t EntryMultres = 1;
// Below a FRAME_TYPE_PROTECTED slot.
constexpr ptrdiff_t ProtectedIndex = 1;
}
constexpr Value frameVarargSlotValue(u32 closure, u32 distance) {
	return (static_cast<Value>((distance << FRAME_LINK_SLOT_SHIFT) | FRAME_TYPE_VARG | static_cast<u32>(ValueTag::Closure)) << VALUE_HEADER_SHIFT) | closure;
}
// 0 for the slot below a fixed window.
constexpr u32 frameVarargDistance(Value slot) {
	const u32 header = valueHeader(slot);
	return (header & FRAME_TYPE_MASK) == FRAME_TYPE_VARG ? header >> FRAME_LINK_SLOT_SHIFT : 0u;
}
// distance = supplied arguments + 1.
constexpr i32 frameVarargCount(u32 distance, u32 numParams) { return std::max(static_cast<i32>(distance) - 1 - static_cast<i32>(numParams), 0); }
// The kind of a detached activation, in its link.
constexpr u32 FRAME_COMPLETION = 1u;
constexpr u32 FRAME_EXCEPTION = 2u;
constexpr u32 FRAME_NMI = 4u;
// The activation was entered by an implicit invocation (metamethod, operator,
// protected handler): its results go to a fixed receiving slot.
constexpr u32 FRAME_IMPLICIT_RESULT = 1u << 3;
// The activation is the target of a protected call, on a callee register
// (FRAME_TYPE_PROTECTED) or detached.
constexpr u32 FRAME_PROTECTED = 1u << 4;
// Kinds that put the interrupted MULTRES back. A RET leaves the ordinary
// caller-receives-results path on the link's type bits alone (LuaJIT BC_RET:
// `ands CARG1, PC, #FRAME_TYPE; bne`); the ordinary RET reads its receiver
// from the caller's CALL word (CPU::callReceiver).
constexpr u32 FRAME_SPECIAL_RETURN = FRAME_COMPLETION | FRAME_PROTECTED | FRAME_IMPLICIT_RESULT | FRAME_EXCEPTION;
constexpr Value frameDetachedSlotValue(u32 closure, u32 flags, u32 resumeIndex) {
	return (static_cast<Value>((resumeIndex << FRAME_LINK_INDEX_SHIFT) | (flags << FRAME_LINK_SLOT_SHIFT) | FRAME_TYPE_DETACHED | static_cast<u32>(ValueTag::Closure)) << VALUE_HEADER_SHIFT) | closure;
}
// The FRAME_* kind of the frame whose real slot holds `link`.
constexpr u32 frameLinkFlags(Value link) {
	const u32 header = valueHeader(link), type = header & FRAME_TYPE_MASK;
	return type == FRAME_TYPE_DETACHED ? (header >> FRAME_LINK_SLOT_SHIFT) & 0xffu : type == FRAME_TYPE_PROTECTED ? FRAME_PROTECTED : 0u;
}
// The same link as a protected target.
constexpr Value frameProtectedLink(Value link) {
	const u32 header = valueHeader(link);
	const u32 marked = (header & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED ? header | (FRAME_PROTECTED << FRAME_LINK_SLOT_SHIFT) : header | FRAME_TYPE_PROTECTED;
	return (static_cast<Value>(marked) << VALUE_HEADER_SHIFT) | valuePayload(link);
}
// The low word still carries CALL's open/fixed result count. An implicit
// invocation writes its receiving slot and never publishes an open count.
struct CallResultPlacement {
	constexpr bool operator==(const CallResultPlacement&) const = default;
	i32 base;
	u32 word;
	// A predicate consumes the first result as a branch, never as a VM slot.
	// These destinations are outside every possible register backing; the
	// native register-return gate already hands them to semantic return.
	static constexpr i32 predicateBase = 1 << 30;
	static constexpr CallResultPlacement predicate(bool expected) { return single(predicateBase | expected); }
	constexpr bool isPredicate() const { return (base & predicateBase) != 0; }
	// A suspended CAT needs the destination, window base and unread prefix
	// of its issued instruction, not a frame.
	static constexpr i32 concatBase = 1 << 29;
	// Fields of a placement word: the selected result count, or an unread
	// concat prefix's register and length.
	static constexpr u32 fieldMask = 0x7fffu;
	constexpr bool isOperator() const { return base >= concatBase; }
	constexpr bool isConcat() const { return (base & concatBase) != 0; }
	static constexpr CallResultPlacement concat(int dest, int first, int unread) {
		return {concatBase | (dest << 15) | first, single(0).word | (static_cast<u32>(unread) << 16)};
	}
	constexpr int concatDestination() const { return (base & (concatBase - 1)) >> 15; }
	constexpr int concatFirst() const { return base & fieldMask; }
	constexpr int concatUnread() const { return (word >> 16) & fieldMask; }
	constexpr bool skipsFor(bool truth) const { return truth != ((base & 1) != 0); }
	static constexpr u32 implicitBit = 1u << 31;

	static constexpr CallResultPlacement call(i32 base, i32 requested) {
		return {base, requested < 0 ? 0u : static_cast<u32>(encodeFixedValueCount(requested))};
	}
	static constexpr CallResultPlacement single(i32 base) {
		return {base, static_cast<u32>(encodeFixedValueCount(1)) | implicitBit};
	}
	static constexpr CallResultPlacement discard() {
		return {0, static_cast<u32>(encodeFixedValueCount(0)) | implicitBit};
	}
	static constexpr CallResultPlacement frame(i32 base, i32 count, u32 flags) {
		return {base, static_cast<u32>(count) | ((flags & FRAME_IMPLICIT_RESULT) != 0u ? implicitBit : 0u)};
	}
	constexpr u32 countWord() const { return word & ~implicitBit; }
	constexpr int selected(int available) const { return decodeValueCount(word & fieldMask, available); }
	constexpr int limit() const { return selected(-1); }
	constexpr bool implicit() const { return (word & implicitBit) != 0u; }
	// An explicit CALL with an open result count (C == 0): its results are
	// the open values the next instruction consumes through MULTRES.
	constexpr bool open() const { return word == 0u; }
};

// Architectural words for a new activation. The same record is published
// through the RAM port or into a backing already admitted by a native grant.
struct FrameEntryControl {
	i32 stackBase, capacity;

	// The extent is not a control word (CallFrame::registers).
	template<typename Write> void writeWords(Write&& write) const {
		write(FrameField::StackBase, static_cast<u32>(stackBase));
	}
};

struct CallFrame {
	Thread* thread = nullptr;
	CallFrame* previous = nullptr;
	CallFrame* next = nullptr;
	Memory* controlMemory = nullptr;
	u32 controlOffset = 0;
	u8* nativeControl = nullptr;
	void bindControl(Memory& memory, u32 offset);
	// A live frame's view is bound to its control words (Thread::bindFrameControl),
	// so a field read is one load, as LuaJIT reads its frame slots off BASE.
	u32 readControl(FrameField field) const {
		return readLE32(nativeControl + static_cast<u32>(field));
	}
	i32 readWindow(FrameField field) const {
		return static_cast<i32>(readControl(field));
	}
	void writeControl(FrameField field, u32 word) {
		controlMemory->writeRamRecordWord(controlOffset + static_cast<u32>(field), word);
	}
	// MULTRES (ThreadField::Multres, one per thread as in LuaJIT): the end of the open
	// values produced by the last open producer (CALL/VARARG/RET into an open
	// receiver), read only by the open consumer that follows it (CALL with
	// B == 0, RET with D == 0, SETLIST with an open count). It is NOT the
	// extent of live registers: register writes never change it, and the GC
	// scans the stack up to StackTop (gc_heap.cpp), as LuaJIT scans to
	// th->top (lj_gc.c gc_traverse_thread). Do not reintroduce a per-write
	// "extend top": it cost the interpreter a compare and select on every
	// register store.
	void setTop(i32 top);
	i32 top() const;
	// The running frame's published position (ThreadField::Pc). Not valid for
	// a suspended frame: CPU::framePc reads either.
	u32 pc() const;
	void setPc(u32 pc);
	void placeResultTop(CallResultPlacement result, int count) {
		if (result.open()) setTop(result.base + count);
	}
	// The frame slot directly below the bound window.
	u32 closureAddress() const { return valuePayload(registers.slots()[-1]); }
	inline void setClosure(u32 closure);
	// The frame's real slot: below a variadic window's supplied arguments.
	const Value* linkSlot() const {
		const Value* below = registers.slots() - 1;
		return below - static_cast<ptrdiff_t>(frameVarargDistance(*below));
	}
	// The caller's resume position, from this frame's link.
	u32 callerResumeIndex() const { return frameLinkIndex(*linkSlot()); }
	u32 controlFlags() const { return frameLinkFlags(*linkSlot()); }
	bool hasControlFlag(u32 mask) const { return (controlFlags() & mask) != 0; }
	// The receiver of a detached activation.
	CallResultPlacement receiver(u32 flags) const {
		const Value* slot = linkSlot();
		return CallResultPlacement::frame(static_cast<i32>(valuePayload(slot[-FrameControlSlot::ReceiverBase])),
			static_cast<i32>(valuePayload(slot[-FrameControlSlot::ReceiverWord])), flags);
	}
	i32 entryMultres() const { return static_cast<i32>(valuePayload(linkSlot()[-FrameControlSlot::EntryMultres])); }
	// The record of a protected target (FRAME_PROTECTED).
	u32 protectedIndex() const {
		const Value* slot = linkSlot();
		return valuePayload((valueHeader(*slot) & FRAME_TYPE_MASK) == FRAME_TYPE_PROTECTED
			? slot[-FrameControlSlot::ProtectedIndex] : slot[-FrameControlSlot::ReceiverBase]);
	}
	inline void enterProtected(u32 continuation);
	u32 varargDistance() const { return frameVarargDistance(registers.slots()[-1]); }
	u32 functionAddress() const { return ClosureRecord::prototype(*controlMemory, closureAddress()); }
	u32 captureAddress(u32 index) const {
		return controlMemory->readRamRecordWord(ClosureRecord::captureWordAddress(closureAddress(), index));
	}
	u32 captureCount() const {
		return ClosureRecord::captureCount(*controlMemory, closureAddress());
	}
	// A frame executes in its closure's domain (ClosureRecord binding): the
	// record keeps no copy.
	ExecutionDomainId executionDomain() const { return ClosureRecord::domain(*controlMemory, closureAddress()); }
	void initializeControl(const FrameEntryControl& entry);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// Only used inside a grant that already admitted the linear frame/stack
	// backing and recorded those ranges for history.
	u32 readAdmittedControl(FrameField field) const {
		return readLE32(nativeControl + static_cast<u32>(field));
	}
	i32 readAdmittedWindow(FrameField field) const {
		return static_cast<i32>(readAdmittedControl(field));
	}
	void writeAdmittedControl(FrameField field, u32 word) {
		writeLE32(nativeControl + static_cast<u32>(field), word);
	}
#endif
	i32 stackBase() const { return readWindow(FrameField::StackBase); }
	// The frame's registers end where `registers` does: no control word
	// stores the extent (LuaJIT keeps none either: curr_topL is base +
	// framesize, lj_obj.h). The running frame ends at ThreadField::StackTop.
	// A frame resumed by a return gets its function's registers again
	// (CPU::publishCaller); until then a suspended frame's view is the host's
	// own and no reader of the stack depends on it (registerCount below).
	void growRegisterWindow(i32 capacity);
	// The registers the stack alone gives this frame (Thread::bindFrameViews,
	// debuggers): the running frame ends at StackTop, a suspended one below
	// the activation above it.
	inline i32 registerCount() const;
	Blua32ExecutionImage* executionImage = nullptr;
	// Prepared code of the frame's function; null until the interpreter binds it.
	PreparedCode* code = nullptr;
	bool hotCallEntry = false; // An activation event, not a branch to word zero.
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// The native grant owns this activation until return or publication
	// before an observer. Its call site stays live until publication.
	const NativeBlockExitSite* pendingNativeCall = nullptr;
	u32 pendingNativeClosure;
	i32 pendingNativeStackBase;
	// 0, or a variadic window's distance to its real frame slot.
	u32 pendingNativeVarargDistance;
	// Host translation binding for the suspended caller. Not guest/saved state.
	void* const* nativeContinuationCell = nullptr;
	u32 nativeContinuationPc = 0;
#endif
	ValueSpan registers;
};

} // namespace bmsx
