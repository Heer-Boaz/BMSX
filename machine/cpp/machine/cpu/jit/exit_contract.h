#pragma once

#include <algorithm>
#include <optional>

#include "common/primitives.h"
#include "machine/cpu/value.h"
#include "spec/blua32/memory_access_kind.h"

namespace bmsx {

// MULTRES of the traced frame at an exit or block edge. NOT a register extent.
//
// Contract (rule 7 of CPU::runLoop, ThreadField::Multres in call_state.h): the
// frame's Top word holds MULTRES, the count an open producer (a CALL or
// VARARG requesting all results, a RET into such a CALL) hands to the next
// open consumer (a CALL supplying open arguments, an open RET, an open
// SETLIST). Ordinary
// register writes do not change it, and outside such a producer/consumer pair
// its value is dead: no consumer can read it before the next producer
// overwrites it. The GC no longer derives liveness from it (it scans a frame
// to base + capacity), so the trace need not raise it on stores.
//
// This mirrors LuaJIT's snapshot restore (lj_snap.c, lj_snap_restore, "Compute
// current stack top"): only a MULTRES consumer (BC_CALLM, BC_CALLMT, BC_RETM,
// BC_TSETM) resumes with an exact L->top = frame + snap->nslots; every other
// resume point gets curr_topL(L), the frame extent, i.e. a don't-care for Lua
// semantics. LuaJIT's recorder never tracks a running "highest written slot".
//
// Two states, one signed word (shared with the sljit leave gate, gate.cpp):
//   placed(n)  operand < 0 (= ~n): the trace itself set MULTRES to n at a
//              statically known point (inline frame entry/return); the exit
//              or edge stores n to NativeBlockRunState::registerTop.
//   {}         operand == 0: registerTop already holds the value, either the
//              incoming one loaded at grant entry or one a runtime datapath
//              (open VARARG, open builtin result) wrote. Nothing is stored.
// History: an earlier contract carried a third "floor" state raised by
// written() after every completed register write, which cost a compare and
// store at each exit/edge and a floor guard before open inline calls. Do not
// reintroduce it; nothing reads an extent from this word any more.
struct NativeFrameTop {
	i32 operand = 0;
	static constexpr NativeFrameTop placed(int slots) { return {~slots}; }
	constexpr bool exact() const { return operand < 0; }
	// The placed MULTRES. Only meaningful when exact().
	constexpr int value() const { return ~operand; }
	constexpr int resolve(int incoming) const { return exact() ? value() : incoming; }
};

// Physical extents relative to the root frame base/depth. Neither is the
// Lua register top: a call can use the whole prototype window on a side exit.
struct NativeTraceStack {
	u32 slots = 0;
	u16 depth = 0, rootResults = 0;
	bool covers(NativeTraceStack need) const { return slots >= need.slots && depth >= need.depth && rootResults >= need.rootResults; }
	void include(NativeTraceStack other) {
		slots = std::max(slots, other.slots);
		depth = std::max(depth, other.depth);
		rootResults = std::max(rootResults, other.rootResults);
	}
};

struct NativeClosureIdentity {
	u32 address = 0, captures = 0;
};

// A side compiler borrows only this region-owned, immutable part of its
// parent guard. The CPU may retire the page entry while the compiler runs.
struct NativeTraceSnapshot {
	u32 currentPc, lastPc, slots;
	NativeFrameTop top;
	u16 captures;
	bool hasCompletedInstruction = true;
	NativeTraceStack checkedStack{};
	NativeClosureIdentity rootClosure{};
	const u32* map = nullptr;
	const u32* registerHints = nullptr;
};

// Terminal link of an observed path. An explicitly prepared baseline has
// no trace; a recorded returning function can be entered by the recorder.
enum class NativeTraceLink : u8 { NotRecorded, Interpreter, Return, Loop, Root };

enum class NativeBlockExit : u8 {
	Continue,
	ScalarBoundary,
	Halt,
	Call,
	CompletedCall,
	Return,
	ReadField,
	WriteField,
	ReadMemory,
	WriteMemory,
	SkipInstruction,
	WriteUpvalue,
	Vararg,
	InvalidConstant,
	InvalidOperand,
	ReadIndex,
	WriteIndex,
	ReadInteger,
	WriteInteger,
	Length,
	AllocateTable,
	CopyTemplate,
	SetList,
	ControlFault,
	ControlBoundary,
	ExceptionReturn,
	Concat,
	ConcatRange,
	CreateClosure,
	WriteWords,
	WriteControl,
	ReadUpvalue,
	IterateTable,
	RegisterClosingSlot, CloseJump, PrepareFor, ReservedInstruction, HardHalt,
	Count,
};

// Immutable entry layout of a fixed-arity ordinary closure call.
struct NativeFixedCallPlan {
	u32 prototype, entryPc, capacity;
	int copied, padded;
	// The callee is the RomFunction of `prototype` (its identity), not a closure of it.
	bool romFunction;
};

// A rooted exact closure is a constant operand in guards and frame snapshots.
// The stable operand pair used by an ADD, SUB or MUL specialization.
struct NativeArithmeticFeedback {
	ValueTag left, right;
	bool operator==(const NativeArithmeticFeedback&) const = default;
};

// Runtime operands accompany the exit kind. Counts for activation transfers
// are actual counts; -1 selects the open window. Guest frame words retain
// the instruction encoding at the frame-control boundary.
union NativeExitOperands {
	struct Scope { u16 slot; } scope;
	struct NumericFor { u32 target; u16 base; } numericFor;
	struct Replay {
		bool hasCompletedInstruction;
		std::optional<NativeArithmeticFeedback> arithmetic{};
	} replay;
	struct Call { u16 callee; i16 supplied, requested; } call;
	struct Return { u16 first; i16 produced; } returned;
	struct Vararg { u16 first; i16 requested; } vararg;
	struct Table {
		i32 value, receiver, key;
		std::optional<ValueTag> resultProof{};
	} table;
	struct Length { u16 result, source; } length;
	struct Iterator { u16 base, first, count; } iterator;
	struct Memory {
		u32 displacement;
		u16 slot;
		i16 address;
		MemoryAccessKind format;
		u16 wordCount;
	} memory;
	struct Control { u16 slot, field; } control;
	struct Upvalue { u16 slot, capture; } upvalue;
	struct Allocation { u16 result, arraySize, hashSize; } allocation;
	// TDUP: the template ordinal in the executing image.
	struct TemplateCopy { u16 result; u32 ordinal; } templateCopy;
	struct Concat { u16 result; i32 left, right; } concat;
	struct SetList { u32 offset; u16 table; } setList;
	struct ConcatRange { u16 result, first, count; } concatRange;
	struct Closure { u32 operand; u16 result; bool addressRegister; } closure;
};

} // namespace bmsx
