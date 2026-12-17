#pragma once

#include <algorithm>
#include <cstdint>
#include <array>

#include "common/primitives.h"
#include "machine/cpu/frames/closure.h"
#include "machine/cpu/values/value_slots.h"
#include "machine/memory/memory.h"
#include "spec/blua32/execution_domain.h"
#include "spec/blua32/opcode.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {

struct Thread;

// One to-be-closed value (Lua 5.5 tbclist): the frame that owns it, by its base, the
// register it lives in and the value. The value's tag is the high part of Flags.
enum class ProtectedField : u32 { Flags = 0, Caller = 4, Base = 8, Wanted = 12, ValueWord = 16 };
constexpr u32 PROTECTED_CALL_BYTES = 20;
constexpr u32 PROTECTED_VALUE_TAG_SHIFT = 9;
// lj_err.c: an error inside a message handler runs the handler again, this many deep.
constexpr u32 MAX_MESSAGE_HANDLER_DEPTH = 31u;

// lj_frame.h FRAME_FUNC | FRAME_PC. BASE[-1] is a single slot with
// the function address and a return link, not a tagged function.
// ThreadField::Base and Pc name only the running frame. A walker
// reads the caller's A at PC-4 before stepping down (FrameCursor).
// The high bit distinguishes links during linear GC stack scans.
constexpr u32 FRAME_MARK = 0x80000000u;
constexpr u32 FRAME_DELTA = 0x40000000u;
constexpr u32 FRAME_TYPE_MASK = 3u;
constexpr u32 FRAME_LINK_SLOT_SHIFT = 2u, FRAME_LINK_INDEX_SHIFT = 10u;
static_assert(CART_ROM_END <= FRAME_DELTA);
// frame_isff: a builtin's frame slot holds its id. No bc[0] lies that low.
constexpr u32 FRAME_BUILTIN_LIMIT = 256u;
static_assert(SYSTEM_BLUA32_IMAGE_ADDRESS >= FRAME_BUILTIN_LIMIT);

constexpr bool frameIsBuiltin(Value slot) { return valuePayload(slot) < FRAME_BUILTIN_LIMIT; }
constexpr ValueTag frameFunctionTag(u32 address) {
	return address < FRAME_BUILTIN_LIMIT ? ValueTag::BuiltinFunction
		: address - RAM_BASE < MAIN_RAM_SIZE ? ValueTag::Closure : ValueTag::RomFunction;
}
constexpr Value frameSlotFunction(Value slot) {
	return valueFromTag(frameFunctionTag(valuePayload(slot)), valuePayload(slot));
}
constexpr Value stackSlotValue(Value slot) {
	return valueHeader(slot) & FRAME_MARK ? frameSlotFunction(slot) : slot;
}
constexpr Value frameSlotValue(Value function, u32 link) {
	return (static_cast<Value>(link) << VALUE_HEADER_SHIFT) | valuePayload(function);
}
constexpr u32 frameDelta(u32 delta, u32 flags, u32 type) {
	return FRAME_MARK | FRAME_DELTA | (delta << FRAME_LINK_INDEX_SHIFT) | (flags << FRAME_LINK_SLOT_SHIFT) | type;
}
constexpr u32 frameDeltaSlot(Value link) { return (valueHeader(link) >> FRAME_LINK_SLOT_SHIFT) & 0xffu; }
inline u32 frameInstruction(const Memory& memory, Value link) {
	return readLE32(memory.guestBase() + (valueHeader(link) & ~FRAME_MARK) - INSTRUCTION_BYTES);
}
// BC_CALLT replaces FRAME_FUNC only. Retire a vararg slot even when
// no argument covers it.
inline void replaceTailFrame(ValueSpan& stack, u32 oldBase, u32 base, u32 source, u32 count, Value function) {
	const auto slot = base - 1;
	if (base != oldBase) stack.set(oldBase - 1, valueNil());
	stack.set(slot, frameSlotValue(function, valueHeader(stack.get(slot))));
	stack.copyFrom(stack, base, source, count);
}
// A variadic window is relocated above its supplied arguments. The slot
// directly below it is a copy of the function with type Varg and the distance
// down to the frame's real slot, which lies below the arguments and carries
// the link (LuaJIT BC_IFUNCV stores `delta + FRAME_VARG` on the upper slot
// and BC_RETV2_Z walks down by it, vm_arm.dasc). The extras lie between: a
// frame stores neither their base nor their count. As in BC_IFUNCV the distance is in bytes.
constexpr u32 FRAME_TYPE_VARG = 1u;
// FRAME_PCALL / FRAME_PCALLH (lj_frame.h): the target of pcall or xpcall. The
// link is the distance from the target's base down to the base of the pcall
// builtin's own frame: 1 for pcall, 2 for xpcall, whose handler lies in that
// frame's first slot with the function swapped above it (vm_arm.dasc ff_xpcall).
constexpr u32 FRAME_TYPE_PROTECTED = 2u;
constexpr u32 framePcallLink(u32 delta) { return frameDelta(delta, 0u, FRAME_TYPE_PROTECTED); }
// No CALL word entered the activation: a thread's first frame, a host or
// exception entry and every implicit invocation. It is LuaJIT's continuation
// frame (lj_meta.c mmcall, lj_frame.h frame_prevd, frame_contpc): the slot
// below the frame slot is [cont|PC], the link is the distance down to the
// caller's base. The link also carries the FRAME_* kind. A thread's first
// frame has distance 0 and no PC.
constexpr u32 FRAME_TYPE_DETACHED = 3u;
constexpr u32 FRAME_DETACHED_SLOTS = 2u;
// Slots below a detached frame's slot, as distances down from it.
namespace FrameControlSlot {
// [cont|PC]: the payload is the continuation (FrameCont) of an implicit
// invocation; the header is FRAME_MARK | the caller's resume PC.
constexpr ptrdiff_t Continuation = 1;
// The MULTRES the activation interrupted, an Integer, put back when it is
// left: such an activation can start between an open producer and its
// consumer (UCLO runs __close between VARARG/CALL and RET B=0; Lua 5.5 keeps
// that count in the CallInfo across luaF_close, OP_RETURN ci->u2.nres).
// LuaJIT has no counterpart. An unwinding continuation (ErrHandler,
// CloseUnwind, CloseThread) keeps the error in flight here instead: MULTRES
// is dead while frames are discarded.
constexpr ptrdiff_t EntryMultres = 2;
}
// vm_arm.dasc ->cont_nop, ->cont_ra, ->cont_condt, ->cont_condf, ->cont_cat.
// Each reads its operands from the caller's instruction at PC-4: A is the
// destination, a comparison's JMP follows it, CAT's B starts the operands.
// A __concat frame lies on its operand pair (lj_meta.c lj_meta_cat), so
// cont_cat takes the unread prefix from the frame's position:
//   [B ...][multres][cont|PC][mo|delta][o1][o2]
// The result goes to the multres slot; CAT goes on from B to there.
// LuaJIT runs an xpcall message handler and (Lua 5.5) a __close method by
// recursing on the host stack (lj_err.c, lfunc.c). Here each is a frame whose
// continuation goes on with the unwind: ErrHandler takes the handler's result
// as the error, CloseUnwind goes on to the catching pcall, CloseThread to the
// end of the thread (coroutine.close).
namespace FrameCont {
constexpr u32 Nop = 0u, Ra = 1u, CondT = 2u, CondF = 3u, Cat = 4u, ErrHandler = 5u, CloseUnwind = 6u, CloseThread = 7u;
}
constexpr Value frameVarargSlotValue(Value function, u32 distance) {
	return frameSlotValue(function, FRAME_MARK | (distance << 3) | FRAME_TYPE_VARG);
}
// 0 for the slot below a fixed window.
constexpr u32 frameVarargDistance(Value slot) {
	const u32 header = valueHeader(slot);
	return (header & FRAME_TYPE_MASK) == FRAME_TYPE_VARG ? (header & ~FRAME_MARK) >> 3 : 0u;
}
// distance = supplied arguments + 1.
constexpr i32 frameVarargCount(u32 distance, u32 numParams) { return std::max(static_cast<i32>(distance) - 1 - static_cast<i32>(numParams), 0); }
// The kind of a detached activation, in its link.
constexpr u32 FRAME_COMPLETION = 1u;
constexpr u32 FRAME_EXCEPTION = 2u;
constexpr u32 FRAME_NMI = 4u;
// The activation has a continuation (FrameCont) that receives its results.
constexpr u32 FRAME_IMPLICIT_RESULT = 1u << 3;
constexpr Value frameDetachedSlotValue(Value function, u32 flags, u32 delta) {
	return frameSlotValue(function, frameDelta(delta, flags, FRAME_TYPE_DETACHED));
}
// frame_prevd: the distance from a detached frame's slot down to its caller's base.
constexpr u32 frameLinkDelta(Value link) { return (valueHeader(link) & (FRAME_DELTA - 1u)) >> FRAME_LINK_INDEX_SHIFT; }
// frame_contpc.
constexpr u32 frameContPc(const Value* slot) { return valueHeader(slot[-FrameControlSlot::Continuation]) & ~FRAME_MARK; }
// A __concat frame: the only detached frame that does not start at its caller's top.
constexpr bool frameIsConcat(const Value* slot) {
	return (frameDeltaSlot(*slot) & FRAME_IMPLICIT_RESULT) != 0u && valuePayload(slot[-FrameControlSlot::Continuation]) == FrameCont::Cat;
}
// The FRAME_* kind of the frame whose real slot holds `link`.
constexpr u32 frameLinkFlags(Value link) {
	const u32 header = valueHeader(link), type = header & FRAME_TYPE_MASK;
	return type == FRAME_TYPE_DETACHED ? frameDeltaSlot(link) : 0u;
}
// How an implicit invocation delivers its first result (lj_meta.c: the cont
// argument of mmcall): the continuation kind, and for CAT the operand range
// the frame is placed on.
struct ImplicitCall {
	u32 continuation;
	// CAT only: B and the length of the unread prefix.
	int first = 0, unread = 0;
	static constexpr ImplicitCall discard() { return {FrameCont::Nop}; }
	static constexpr ImplicitCall single() { return {FrameCont::Ra}; }
	static constexpr ImplicitCall predicate(bool expected) { return {expected ? FrameCont::CondT : FrameCont::CondF}; }
	static constexpr ImplicitCall concat(int first, int unread) { return {FrameCont::Cat, first, unread}; }
};

// The control slots of a detached activation: lj_meta.c mmcall writes the
// continuation, vmeta_binop the PC.
inline void writeFrameControl(ValueSpan& stack, size_t slot, u32 continuation, u32 pc, Value saved) {
	stack.set(slot - FrameControlSlot::Continuation, (static_cast<Value>(FRAME_MARK | pc) << VALUE_HEADER_SHIFT) | continuation);
	stack.set(slot - FrameControlSlot::EntryMultres, saved);
}

// A host view of one activation: its register window. A thread owns two (thread.h): the running frame,
// the counterpart of the interpreter registers BASE, KBASE and PC in LuaJIT's
// vm_arm.dasc, and the frame a return hands over to. No view exists per
// suspended frame: BC_RET re-creates the caller's state from its frame slot
// (LFUNC->field_pc, vm_arm.dasc ->BC_RET_Z), and so does CPU::publishCaller.
struct CallFrame {
	Thread* thread = nullptr;
	Memory* controlMemory = nullptr;
	// The window's first slot in the thread's stack. Host state of this view:
	// the thread record publishes only the running frame's (ThreadField::Base).
	i32 stackBaseSlot = 0;
	// MULTRES (ThreadField::Multres, one per thread as LuaJIT's SAVE_MULTRES):
	// how many open values the last open producer left (CALL, VARG or a RET
	// into an open receiver), read only by the open consumer that follows it:
	// CALLM/CALLMT, RETM and TSETM add it to the fixed count in their word.
	// It is NOT the extent of live registers: register writes never change
	// it, and the GC scans the stack up to StackTop (gc_heap.cpp), as LuaJIT
	// scans to th->top (lj_gc.c gc_traverse_thread).
	void setMultres(i32 count);
	i32 multres() const;
	// The running frame's published position (ThreadField::Pc). Not valid for
	// a suspended frame: CPU::readThreadFramePc reads either.
	u32 pc() const;
	void setPc(u32 pc);
	// FRAME_FUNC is an address. Only a value consumer needs its tag.
	u32 functionWord() const { return valuePayload(registers.slots()[-1]); }
	ValueTag functionTag() const { return frameFunctionTag(functionWord()); }
	Value function() const { return frameSlotFunction(registers.slots()[-1]); }
	// The frame's real slot: below a variadic window's supplied arguments.
	const Value* linkSlot() const {
		const Value* below = registers.slots() - 1;
		return below - static_cast<ptrdiff_t>(frameVarargDistance(*below));
	}
	u32 controlFlags() const { return frameLinkFlags(*linkSlot()); }
	bool hasControlFlag(u32 mask) const { return (controlFlags() & mask) != 0; }
	bool isFirstFrame() const {
		const Value* slot = linkSlot();
		return (valueHeader(*slot) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED
			&& frameLinkDelta(*slot) == 0u;
	}
	u32 varargDistance() const { return frameVarargDistance(registers.slots()[-1]); }
	// The frame's function: the guest address of its bc[0] (LFUNC->pc).
	u32 functionPc() const { return bmsx::functionPc(*controlMemory, functionTag(), functionWord()); }
	// Below captureCount, so the function is a closure.
	u32 captureAddress(u32 index) const {
		return controlMemory->readRamRecordWord(ClosureRecord::captureWordAddress(functionWord(), index));
	}
	u32 captureCount() const { return functionCaptureCount(*controlMemory, functionTag(), functionWord()); }
	// Bind the view to a new activation's window.
	void bindWindow(i32 base, size_t capacity);
	i32 stackBase() const { return stackBaseSlot; }
	// The frame's registers end where `registers` does: no control word
	// stores the extent (LuaJIT keeps none either: curr_topL is base +
	// framesize, lj_obj.h). The running frame ends at ThreadField::StackTop.
	// A frame resumed by a return gets its function's registers again
	// (CPU::publishCaller); until then a suspended frame's view is the host's
	// own and no reader of the stack depends on it.
	void growRegisterWindow(i32 capacity);
	ValueSpan registers;
};

} // namespace bmsx
