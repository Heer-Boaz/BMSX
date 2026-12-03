#pragma once

#include <optional>

#include "common/primitives.h"
#include "machine/cpu/value.h"
#include "spec/blua32/memory_access_kind.h"

namespace bmsx {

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
	ControlFault,
	ControlBoundary,
	ExceptionReturn,
	Concat,
	ConcatRange,
	CreateClosure,
	WriteWords,
	WriteControl,
	WriteGlobal,
	WriteSystemGlobal,
	ReadUpvalue,
	IterateTable,
	Count,
};

// Immutable entry layout of a fixed-arity ordinary closure call.
struct NativeFixedCallPlan {
	u32 prototype, entryPc, capacity;
	int copied, padded;
};

// The stable operand pair used by an ADD, SUB or MUL specialization.
struct NativeArithmeticFeedback {
	ValueTag left, right;
	bool operator==(const NativeArithmeticFeedback&) const = default;
};

// Runtime operands accompany the exit kind. Counts for activation transfers
// are actual counts; -1 selects the open window. Guest frame words retain
// the instruction encoding at the frame-control boundary.
union NativeExitOperands {
	struct Replay {
		bool hasCompletedInstruction;
		std::optional<NativeArithmeticFeedback> arithmetic{};
		bool contradictedCall = false;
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
	struct Global { u32 index; u16 slot; } global;
	struct Allocation { u16 result, arraySize, hashSize; } allocation;
	struct Concat { u16 result; i16 left, right; } concat;
	struct ConcatRange { u16 result, first, count; } concatRange;
	struct Closure { u32 address; u16 result, flags; } closure;
};

} // namespace bmsx
