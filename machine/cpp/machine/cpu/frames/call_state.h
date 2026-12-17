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
// ProtectedField::Caller names the frame that issued the record by its base: a base identifies
// a live frame and grows with depth. A record issued without a frame has none.
constexpr u32 PROTECTED_NO_CALLER = 0xffffffffu;
constexpr u32 PROTECTED_VALUE_TAG_SHIFT = 9;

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
static_assert(MAX_FUNCTION_INSTRUCTIONS == (FRAME_DELTA >> FRAME_LINK_INDEX_SHIFT));
static_assert(MAIN_RAM_SIZE <= MAX_FUNCTION_INSTRUCTIONS * INSTRUCTION_BYTES);
static_assert(MAX_FUNCTION_SLOTS <= 1u << (FRAME_LINK_INDEX_SHIFT - FRAME_LINK_SLOT_SHIFT));

constexpr ValueTag frameFunctionTag(u32 address) {
	return address - RAM_BASE < MAIN_RAM_SIZE ? ValueTag::Closure : ValueTag::RomFunction;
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
// A normal link points just past CALL. A protected target is displaced
// from A. Only protected and detached entries need an explicit distance.
constexpr u32 frameDelta(u32 index, u32 slot, u32 type) {
	return FRAME_MARK | FRAME_DELTA | (index << FRAME_LINK_INDEX_SHIFT) | (slot << FRAME_LINK_SLOT_SHIFT) | type;
}
constexpr u32 frameCallLink(u32 pc, u32 firstPc, u32 slot, u32 type = 0) {
	return type ? frameDelta((pc - firstPc) / INSTRUCTION_BYTES, slot, type) : FRAME_MARK | pc;
}
constexpr u32 frameLinkIndex(Value link, u32 firstPc) {
	const u32 word = valueHeader(link);
	return word & FRAME_DELTA ? (word & (FRAME_DELTA - 1u)) >> FRAME_LINK_INDEX_SHIFT
		: ((word & ~FRAME_MARK) - firstPc) / INSTRUCTION_BYTES;
}
constexpr u32 frameDeltaSlot(Value link) { return (valueHeader(link) >> FRAME_LINK_SLOT_SHIFT) & 0xffu; }
inline u32 frameInstruction(const Memory& memory, Value link) {
	return readLE32(memory.guestBase() + (valueHeader(link) & ~FRAME_MARK) - INSTRUCTION_BYTES);
}
inline u32 frameLinkRegister(const Memory& memory, Value link) {
	return valueHeader(link) & FRAME_DELTA ? frameDeltaSlot(link) : instructionA(frameInstruction(memory, link));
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
// FRAME_PCALL (lj_frame.h). The slot below the real link holds nil
// for pcall or the error function for xpcall. A runtime continuation
// (e.g. nested pcall(pcall, ...)) instead stores its Integer record index.
constexpr u32 FRAME_TYPE_PROTECTED = 2u;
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
// invocation, or the protected record index of a protected target
// (FRAME_PROTECTED); the header is FRAME_MARK | the caller's resume PC.
constexpr ptrdiff_t Continuation = 1;
// The MULTRES the activation interrupted, an Integer, put back when it is
// left: such an activation can start between an open producer and its
// consumer (UCLO runs __close between VARARG/CALL and RET B=0; Lua 5.5 keeps
// that count in the CallInfo across luaF_close, OP_RETURN ci->u2.nres).
// LuaJIT has no counterpart.
constexpr ptrdiff_t EntryMultres = 2;
// Below a FRAME_TYPE_PROTECTED slot.
constexpr ptrdiff_t Protected = 1;
}
// vm_arm.dasc ->cont_nop, ->cont_ra, ->cont_condt, ->cont_condf, ->cont_cat.
// Each reads its operands from the caller's instruction at PC-4: A is the
// destination, a comparison's JMP follows it, CAT's B starts the operands.
// A __concat frame lies on its operand pair (lj_meta.c lj_meta_cat), so
// cont_cat takes the unread prefix from the frame's position:
//   [B ...][multres][cont|PC][mo|delta][o1][o2]
// The result goes to the multres slot; CAT goes on from B to there.
namespace FrameCont {
constexpr u32 Nop = 0u, Ra = 1u, CondT = 2u, CondF = 3u, Cat = 4u;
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
// The activation was entered by an implicit invocation (metamethod, operator,
// protected handler): its results go to a fixed receiving slot.
constexpr u32 FRAME_IMPLICIT_RESULT = 1u << 3;
// The activation is the target of a protected call, on a callee register
// (FRAME_TYPE_PROTECTED) or detached.
constexpr u32 FRAME_PROTECTED = 1u << 4;
// Kinds that put the interrupted MULTRES back. A RET leaves the ordinary
// caller-receives-results path on the link's type bits alone (LuaJIT BC_RET:
// `ands CARG1, PC, #FRAME_TYPE; bne`); the ordinary RET reads its receiver
// from the caller's CALL word (callReceiver).
constexpr u32 FRAME_SPECIAL_RETURN = FRAME_COMPLETION | FRAME_PROTECTED | FRAME_IMPLICIT_RESULT | FRAME_EXCEPTION;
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
	return type == FRAME_TYPE_DETACHED ? frameDeltaSlot(link) : type == FRAME_TYPE_PROTECTED ? FRAME_PROTECTED : 0u;
}
// The low word still carries CALL's open/fixed result count. An implicit
// invocation writes its receiving slot and never publishes an open count.
struct CallResultPlacement {
	constexpr bool operator==(const CallResultPlacement&) const = default;
	i32 base;
	u32 word;
	// A predicate consumes the first result as a branch, never as a VM slot.
	// These destinations are outside every possible register backing. the
	static constexpr i32 predicateBase = 1 << 30;
	static constexpr CallResultPlacement predicate(bool expected) { return single(predicateBase | expected); }
	constexpr bool isPredicate() const { return (base & predicateBase) != 0; }
	// A suspended CAT needs the destination, window base and unread prefix
	// of its issued instruction, not a frame.
	static constexpr i32 concatBase = 1 << 29;
	// Fields of a placement word: the selected result count, or an unread
	// concat prefix's register and length.
	static constexpr u32 fieldMask = 0x7fffu;
	// ThreadField::ReturnCount only: the resumer wants no status prefix.
	static constexpr u32 wrapBit = 1u << 15;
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

	// An implicit open receiver is the protected continuation at base,
	// not a MULTRES window. It survives a coroutine transfer in RAM.
	static constexpr CallResultPlacement protectedCall(u32 index) {
		return {static_cast<i32>(index), implicitBit};
	}
	constexpr bool isProtected() const { return word == implicitBit; }
	static constexpr CallResultPlacement call(i32 base, i32 requested) {
		return {base, requested < 0 ? 0u : static_cast<u32>(encodeFixedValueCount(requested))};
	}
	static constexpr CallResultPlacement single(i32 base) {
		return {base, static_cast<u32>(encodeFixedValueCount(1)) | implicitBit};
	}
	static constexpr CallResultPlacement discard() {
		return {0, static_cast<u32>(encodeFixedValueCount(0)) | implicitBit};
	}
	// The continuation that delivers this placement (lj_meta.c: the cont
	// argument of mmcall).
	constexpr u32 continuation() const {
		if (isPredicate()) return (base & 1) != 0 ? FrameCont::CondT : FrameCont::CondF;
		if (isConcat()) return FrameCont::Cat;
		return implicit() && limit() == 1 ? FrameCont::Ra : FrameCont::Nop;
	}
	constexpr int selected(int available) const { return decodeValueCount(word & fieldMask, available); }
	constexpr int coroutineSourceCount(int produced) const {
		const int prefix = (word & wrapBit) ? 0 : 1;
		return std::clamp(selected(produced + prefix) - prefix, 0, produced);
	}
	constexpr int limit() const { return selected(-1); }
	constexpr bool implicit() const { return (word & implicitBit) != 0u; }
	// An explicit CALL with an open result count (C == 0): its results are
	// the open values the next instruction consumes through MULTRES.
	constexpr bool open() const { return word == 0u; }
};

// The receiver a CALL-entered frame returns to: A and B (results + 1, 0 open)
// of the CALL, CALLM or ITERN word below the return address (vm_arm.dasc
// ->BC_RET_Z reads the same two fields at PC-4).
constexpr CallResultPlacement callReceiver(u32 site) {
	return {static_cast<i32>(instructionA(site)), instructionB(site)};
}

// The control slots of a detached activation: lj_meta.c mmcall writes the
// continuation, vmeta_binop the PC.
inline void writeFrameControl(ValueSpan& stack, size_t slot, u32 continuation, u32 pc, i32 multres) {
	stack.set(slot - FrameControlSlot::Continuation, (static_cast<Value>(FRAME_MARK | pc) << VALUE_HEADER_SHIFT) | continuation);
	stack.set(slot - FrameControlSlot::EntryMultres, valueInteger(multres));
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
	// a suspended frame: CPU::readThreadFramePc reads either.
	u32 pc() const;
	void setPc(u32 pc);
	void placeResultTop(CallResultPlacement result, int count) {
		if (result.open()) setTop(result.base + count);
	}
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
	// The receiver of a detached activation: its continuation applied to the
	// caller's instruction (vm_arm.dasc ->cont_dispatch).
	CallResultPlacement receiver(u32 flags) const;
	i32 entryMultres() const { return static_cast<i32>(valuePayload(linkSlot()[-FrameControlSlot::EntryMultres])); }
	// The record of a protected target (FRAME_PROTECTED).
	u32 protectedIndex() const {
		const Value* slot = linkSlot();
		return valuePayload((valueHeader(*slot) & FRAME_TYPE_MASK) == FRAME_TYPE_PROTECTED
			? slot[-FrameControlSlot::Protected] : slot[-FrameControlSlot::Continuation]);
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
