#pragma once

#include <algorithm>
#include <optional>

#include "common/primitives.h"
#include "machine/cpu/value.h"
#include "spec/blua32/memory_access_kind.h"

namespace bmsx {

// A snapshot describes either an exact Lua top (fixed placement), or the
// incoming top raised by completed writes. A zero floor leaves even an
// unusual incoming top untouched. One signed word also serves the shared gate.
struct NativeFrameTop {
	i32 operand = 0;
	static constexpr NativeFrameTop placed(int slots) { return {~slots}; }
	constexpr bool exact() const { return operand < 0; }
	constexpr int extent() const { return exact() ? ~operand : operand; }
	constexpr NativeFrameTop written(int end) const {
		return end <= extent() ? *this : exact() ? placed(end) : NativeFrameTop{end};
	}
	constexpr int resolve(int incoming) const {
		return exact() ? extent() : operand && operand > incoming ? operand : incoming;
	}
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
		i16 value, receiver, key;
		std::optional<ValueTag> resultProof{};
		u8 extraHashSlots = 0;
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
	struct Concat { u16 result; i16 left, right; } concat;
	struct SetList { u32 offset; u16 table; } setList;
	struct ConcatRange { u16 result, first, count; } concatRange;
	struct Closure { u32 address; u16 result, flags; } closure;
};

} // namespace bmsx
