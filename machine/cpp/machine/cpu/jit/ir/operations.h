#pragma once

#include <algorithm>
#include <array>
#include <limits>
#include <optional>
#include <variant>

#include "machine/cpu/string_id.h"
#include "machine/cpu/jit/compilation_input.h"
#include "machine/cpu/jit/ir/numeric_plan.h"
#include "machine/cpu/jit/record_recipe.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/memory_access_kind.h"

namespace bmsx {

// A value reference is the BLua RK selector: a nonnegative slot, or the
// negative selector of a constant-pool entry. Destinations are slots only.
using NativeValueRef = i32;
using NativeSlot = u16;
inline constexpr NativeValueRef NATIVE_NO_OPERAND = std::numeric_limits<NativeValueRef>::min();

struct NativeSlotRange {
	u32 first = 0;
	u16 count = 0;
	bool open = false;
	constexpr int end() const { return open ? std::numeric_limits<int>::max() : static_cast<int>(first) + count; }
};

struct NativeSlotAccess {
	std::array<NativeValueRef, 3> reads{NATIVE_NO_OPERAND, NATIVE_NO_OPERAND, NATIVE_NO_OPERAND};
	NativeSlotRange writes{};
	NativeSlotRange readsRange{};

	constexpr u32 fixedExtent() const {
		u32 extent = 0;
		for (const int slot : reads)
			if (slot >= 0) extent = std::max(extent, static_cast<u32>(slot + 1));
		for (const auto range : {readsRange, writes})
			if (range.count != 0) extent = std::max(extent, range.first + range.count);
		return extent;
	}
};

enum class NativeAccess : u8 { Read, Write };
enum class NativeGlobalBank : u8 { Execution, System };
enum class NativeTagCheck : u8 { Dynamic, Proved, Rejected };
enum class NativeWordSource : u8 { Dynamic, Integer, Float, Invalid };
enum class NativeGcBarrier : u8 { None, Reference, Dynamic };
enum class NativeNilValue : u8 { Dynamic, Nil, Present };

struct NativeStorePlan {
	NativeNilValue nilValue = NativeNilValue::Dynamic;
	// An admitted type proof removes the tag test, or the whole barrier for
	// values which cannot introduce a collector edge.
	NativeGcBarrier barrier = NativeGcBarrier::Dynamic;
	// An earlier successful store to this receiver/key already marked both
	// value lanes in this straight span. Header effects retain their own mark.
	bool historyValueAdmitted = false;
};

struct NativeReplay {
	constexpr NativeSlotAccess slots() const { return {}; }
};
struct NativeClosingSlot {
	NativeSlot slot;
	constexpr NativeSlotAccess slots() const { return {.reads = {static_cast<i16>(slot), NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}}; }
};
struct NativeMachineTrap {
	NativeBlockExit kind;
	constexpr NativeSlotAccess slots() const { return {}; }
};
struct NativeForControl {
	u32 target;
	NativeSlot base;
	bool prepare;
	constexpr NativeSlotAccess slots() const {
		return {{i16(base), i16(base + 1), i16(base + 2)}, {base, static_cast<u16>(prepare ? 0 : 1)}};
	}
};
struct NativeJump {
	u32 target;
	u16 close = 0;
	constexpr NativeSlotAccess slots() const { return {}; }
};
struct NativeHalt {
	static constexpr auto terminalExit = NativeBlockExit::Halt;
	constexpr NativeSlotAccess slots() const { return {}; }
};
struct NativeInvalidOperand {
	static constexpr auto terminalExit = NativeBlockExit::InvalidOperand;
	constexpr NativeSlotAccess slots() const { return {}; }
};
struct NativeExceptionReturn {
	static constexpr auto terminalExit = NativeBlockExit::ExceptionReturn;
	constexpr NativeSlotAccess slots() const { return {}; }
};
struct NativeReturnSite : NativeExitOperands::Return {
	static constexpr auto terminalExit = NativeBlockExit::Return;
	constexpr NativeSlotAccess slots() const {
		return {.readsRange = {first, static_cast<u16>(std::max<int>(produced, 0)), produced < 0}};
	}
};
struct NativeTableAllocation : NativeExitOperands::Allocation {
	constexpr NativeSlotAccess slots() const { return {.writes = {result, 1}}; }
};
// TDUP (asm_tdup). A record also owns the stores that follow it.
struct NativeTemplateCopy : NativeExitOperands::TemplateCopy {
	const NativeRecordPlan* record = nullptr;
	constexpr NativeSlotAccess slots() const { return {.writes = {result, 1}}; }
};
struct NativeSetList : NativeExitOperands::SetList {
	static constexpr auto terminalExit = NativeBlockExit::SetList;
	constexpr NativeSlotAccess slots() const {
		return {.reads = {static_cast<i16>(table), NATIVE_NO_OPERAND, NATIVE_NO_OPERAND},
			.readsRange = {static_cast<u16>(table + 1), 0, true}};
	}
};
struct NativeConcat : NativeExitOperands::Concat {
	static constexpr auto terminalExit = NativeBlockExit::Concat;
	constexpr NativeSlotAccess slots() const {
		return {.reads = {left, right, NATIVE_NO_OPERAND}, .writes = {result, 1}};
	}
};
struct NativeConcatRange : NativeExitOperands::ConcatRange {
	static constexpr auto terminalExit = NativeBlockExit::ConcatRange;
	constexpr NativeSlotAccess slots() const {
		return {.writes = {result, 1}, .readsRange = {first, count}};
	}
};
struct NativeClosure : NativeExitOperands::Closure {
	static constexpr auto terminalExit = NativeBlockExit::CreateClosure;
	constexpr NativeSlotAccess slots() const {
		return {.writes = {result, 1},
			.readsRange = addressRegister ? NativeSlotRange{operand, 1} : NativeSlotRange{}};
	}
};
struct NativeLiteral {
	NativeSlot result;
	Value value;
	constexpr NativeSlotAccess slots() const { return {.writes = {result, 1}}; }
};
struct NativeConstantLoad {
	NativeSlot result;
	u32 index;
	constexpr NativeSlotAccess slots() const { return {.writes = {result, 1}}; }
};
struct NativeMove {
	NativeSlot result;
	NativeValueRef source;
	ValueMoveKind conversion;
	std::optional<ValueTag> copyTag{};
	NativeTagCheck conversionCheck = NativeTagCheck::Dynamic;
	// A recorded open upvalue is this very SSA slot, provided its cell still points there.
	struct Capture { u16 index; bool store; bool guard = true; };
	std::optional<Capture> capture{};
	constexpr NativeSlot captureSlot() const { return capture->store ? result : static_cast<NativeSlot>(source); }
	constexpr NativeSlotAccess slots() const { return {{source, NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}, {result, 1}}; }
};
// Read the exact SSA value retained by an earlier field definition after
// its last guest-slot name was overwritten. No heap operation or guard.
struct NativeRetainedValue {
	u8 home;
	bool needsTag = false;
};
struct NativeForwardedLoad {
	NativeSlot result;
	u8 home;
	std::optional<ValueTag> tag{};
	bool lastUse = false;
	constexpr NativeSlotAccess slots() const { return {.writes = {result, 1}}; }
};

struct NativeNot {
	NativeSlot result;
	NativeValueRef source;
	std::optional<bool> sourceTruthy{};
	constexpr NativeSlotAccess slots() const { return {{source, NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}, {result, 1}}; }
};
struct NativeClearSlots {
	NativeSlot first;
	u16 count;
	constexpr NativeSlotAccess slots() const { return {.writes = {first, count}}; }
};
struct NativePoolRead {
	NativeSlot result, index;
	NativeWordSource indexPlan = NativeWordSource::Dynamic;
	constexpr NativeSlotAccess slots() const { return {{static_cast<i16>(index), NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}, {result, 1}}; }
};
struct NativeLength {
	NativeSlot result, source;
	constexpr NativeSlotAccess slots() const { return {{static_cast<i16>(source), NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}, {result, 1}}; }
};

// A generic for keeps its iterator, state and closing value in base-3..base-1
// below its control variable. ISNEXT swaps the closing value into place,
// seeds a traversal position in its slot and jumps.
struct NativeIsNext {
	u32 target;
	NativeSlot base;
	constexpr NativeSlotAccess slots() const {
		return {.writes = {static_cast<NativeSlot>(base - 1), 2}, .readsRange = {static_cast<NativeSlot>(base - 3), 4}};
	}
};

// ITERN over a traversal position: the position and count results from base-1.
// A recorded iterator call only checks that no position is present; its copies
// and CALL follow as ordinary rows (rec_iterc).
struct NativeTableIterator {
	NativeSlot base;
	u16 count;
	bool iteratorCall = false;
	constexpr NativeSlotAccess slots() const {
		if (iteratorCall) return {.reads = {static_cast<i16>(base - 1), NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}};
		return {.writes = {static_cast<NativeSlot>(base - 1), static_cast<u16>(count + 1)},
			.readsRange = {static_cast<NativeSlot>(base - 2), 2}};
	}
};
struct NativeGlobalAccess {
	NativeSlot slot;
	u32 index;
	NativeGlobalBank bank;
	NativeAccess access;
	NativeGcBarrier barrier = NativeGcBarrier::Dynamic;
	constexpr NativeSlotAccess slots() const {
		return access == NativeAccess::Read ? NativeSlotAccess{.writes = {slot, 1}}
			: NativeSlotAccess{.reads = {static_cast<i16>(slot), NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}};
	}
};
struct NativeUpvalueAccess {
	NativeSlot slot;
	u16 capture;
	NativeAccess access;
	NativeGcBarrier barrier = NativeGcBarrier::Dynamic;
	std::optional<u8> loopHome{};
	u32 closedCell = 0;
	constexpr NativeSlotAccess slots() const {
		return access == NativeAccess::Read ? NativeSlotAccess{.writes = {slot, 1}}
			: NativeSlotAccess{.reads = {static_cast<i16>(slot), NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}};
	}
};

enum class NativeControlMode : u8 { ReadWord, ReadZero, WriteWord, ConsumeWord, ReadFault, WriteSemantic };
struct NativeControlAccess {
	NativeSlot slot;
	u16 field;
	NativeControlMode mode;
	bool checkPrivilege;
	NativeWordSource operand = NativeWordSource::Dynamic;
	constexpr NativeSlotAccess slots() const {
		switch (mode) {
		case NativeControlMode::ReadWord: case NativeControlMode::ReadZero:
			return {.writes = {slot, 1}};
		case NativeControlMode::WriteWord: case NativeControlMode::ConsumeWord:
			return {.reads = {static_cast<i16>(slot), NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}};
		case NativeControlMode::WriteSemantic:
			return {.reads = {static_cast<i16>(slot), NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}};
		case NativeControlMode::ReadFault:
			return {};
		}
		BMSX_UNREACHABLE();
	}
};

enum class NativeMemoryMode : u8 { Load, Store, StoreWords };
struct NativeMemoryAccess {
	NativeSlot slot;
	NativeValueRef address;
	u32 displacement;
	MemoryAccessKind format;
	NativeMemoryMode mode;
	u16 wordCount;
	NativeTagCheck addressCheck = NativeTagCheck::Dynamic;
	NativeWordSource store = NativeWordSource::Dynamic;

	constexpr NativeSlotAccess slots() const {
		switch (mode) {
		case NativeMemoryMode::Load: return {{address, NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}, {slot, 1}};
		case NativeMemoryMode::Store: return {.reads = {address, static_cast<i16>(slot), NATIVE_NO_OPERAND}};
		case NativeMemoryMode::StoreWords:
			return {.reads = {address, NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}, .readsRange = {slot, wordCount}};
		}
		BMSX_UNREACHABLE();
	}
};

enum class NativeTableMode : u8 { Read, Write, ReadMethod };
enum class NativeTableKey : u8 { Value, Integer, Field };
// A Value key remains a selector in the bytecode and in its semantic exit.
// Its proved representation selects only the reachable lowering arms.
enum class NativeTableIndexType : u8 { Dynamic, Integer, String, Identity, GuardInteger, GuardIdentity };
using NativeOwnFieldAddressId = u8;
// A dynamic bound names its actual SSA operand in the pre-roll frame;
// only an immutable integer is materialized as an immediate.
struct NativeLoopInteger {
	NativeValueRef slot = NATIVE_NO_OPERAND;
	i32 constant = 0;
	bool operator==(const NativeLoopInteger&) const = default;
};
struct NativeArrayRange {
	std::array<NativeLoopInteger, 2> operands; // Invariant stop and step.
	i32 offset;
	u16 previous; // Earlier ABC on the same invariant array size.
	bool ascending, checkProgress;
};
// Deoptimization names the guest operands; native memory operands name a
// separate reference definition (NEWREF), never a decoded slot prediction.
struct NativeIndexOperands {
	NativeValueRef value, receiver;
	i32 key;
	NativeTableKey keyKind;
	bool write;
	constexpr NativeSlotAccess slots() const {
		const NativeValueRef k = keyKind == NativeTableKey::Value ? key : NATIVE_NO_OPERAND;
		if (write) return {.reads = {receiver, k, value}};
		return {.reads = {receiver, k, NATIVE_NO_OPERAND}, .writes = {static_cast<u16>(value), 1}};
	}
};
struct NativeAbsentKey {
	ValueTag keyTag;
	bool emptyHash, bare, freshMiss = false;
};
struct NativeMissingIndex : NativeIndexOperands {
	NativeAbsentKey guard;
};
using NativeReferenceId = u16; // 1-based reference in the region's SSA graph.
struct NativeNewReference {
	NativeValueRef receiver;
	i32 key;
	NativeTableKey keyKind;
	NativeAbsentKey guard;
};
struct NativeReferencedSlot : NativeIndexOperands {
	NativeReferenceId ref;
	std::optional<u8> home{};
	bool wasNonNil = true;
	enum Elision : u8 { Live, Overwritten, SameValue } elided = Live;
	NativeStorePlan store{};
};

struct NativeTableAccess {
	NativeValueRef value;
	NativeValueRef receiver;
	i32 key;
	NativeTableMode mode;
	NativeTableKey keyKind;
	std::optional<ValueTag> resultTag;
	NativeTagCheck receiverCheck = NativeTagCheck::Dynamic;
	ValueTag receiverTag = ValueTag::Table;
	NativeStorePlan store{};
	std::optional<NativeOwnFieldAddressId> ownFieldAddress{};
	NativeTableIndexType indexType = NativeTableIndexType::Dynamic;
	std::optional<ValueTag> identityTag{};
	std::optional<NativeRetainedValue> retainValue{};
	std::optional<u8> loopField{};
	// Region memory operands. A value input becomes an ordinary SSA read;
	// a node input still performs the actual store/load at this source PC.
	std::optional<u8> fieldValueInput{};
	struct NodeHome { u8 home; bool input; };
	std::optional<NodeHome> fieldNode{};
	NativeRecordedHashSlot hash{};
	u16 prototype = 0; // 1-based terminal probe; never an own-node proof.
	u16 hashRef = 0, nextHashUse = 0; // Definition and next use on the recorded path.
	bool hashInput = false;
	// Two SSA operands: capacity and backing vector, never an element value.
	struct ArrayLayout { u8 size, vector; bool input, carried; };
	std::optional<ArrayLayout> arrayLayout{};
	u16 recordedArray = 0;
	const NativeArrayRange* rangeGuard = nullptr;
	bool boundsProved = false;

	// A retained word supplies the whole load when its tag is known or
	// retained as well. In that case the VM result is an alias, not a def.
	constexpr bool definesRetainedResult() const {
		return mode != NativeTableMode::Write && retainValue && (resultTag || retainValue->needsTag);
	}
	constexpr bool readsFixedField() const { return mode == NativeTableMode::Read && keyKind == NativeTableKey::Field; }

	constexpr NativeSlotAccess slots() const {
		const NativeValueRef keySlot = keyKind == NativeTableKey::Value ? key : NATIVE_NO_OPERAND;
		if (mode == NativeTableMode::Write)
			return {.reads = {receiver, keySlot, value}};
		const u16 results = mode == NativeTableMode::ReadMethod ? 2u : 1u;
		return {.reads = {receiver, keySlot, NATIVE_NO_OPERAND}, .writes = {static_cast<u16>(value), results}};
	}
};

struct NativeArithmeticHint {
	std::optional<NativeArithmeticFeedback> feedback;
	NativeNumericFeedbackMode mode = NativeNumericFeedbackMode::None;
};
struct NativeArithmetic {
	NativeSlot result;
	NativeValueRef left, right;
	OpCode operation;
	std::variant<NativeArithmeticHint, NativeNumericPlan> strategy;

	constexpr bool unary() const { return operation == OpCode::UNM || operation == OpCode::BNOT; }
	constexpr NativeSlotAccess slots() const { return {{left, unary() ? NATIVE_NO_OPERAND : right, NATIVE_NO_OPERAND}, {result, 1}}; }
};

struct NativeForLoop {
	u32 target;
	NativeSlot base;
	NativeRecordedFor recorded{};
	ValueTag tag = ValueTag::Integer;
	enum Lap : u8 { Single, First, Steady } lap = Single;
	bool proved = false, rangeFits = false;
	constexpr NativeSlotAccess slots() const {
		const auto k = lap == Steady ? recorded.initializers : 0;
		return {{i16(base), k & NativeRecordedFor::KLimit ? NATIVE_NO_OPERAND : i16(base + 1),
			k & NativeRecordedFor::KStep ? NATIVE_NO_OPERAND : i16(base + 2)}, {base, 1}};
	}
};
struct NativeTruthBranch {
	u32 target;
	NativeValueRef condition;
	bool takeOnTruthy;
	ValueTag lastFalse = ValueTag::False; // ITERL: only nil fails.
	std::optional<bool> sourceTruthy{};
	constexpr NativeSlotAccess slots() const { return {.reads = {condition, NATIVE_NO_OPERAND, NATIVE_NO_OPERAND}}; }
};
enum class NativeComparisonStrategy : u8 { Word, Float, Kernel, LeftInteger, RightInteger };
struct NativeTaggedEquality {
	ValueTag tag;
	bool knownLeft, knownBoth = false;
};
// A recorded SNEW(STRREF(text, index), 1) consumed only by equality.
// The load is read-only. Source geometry and tariffs belong to NativeInstruction.
struct NativeStringSliceEquality {
	u16 callee, required;
	u8 byte, compareWords;
	u16 precedingCycles;
	StringBacking backing;
};
struct NativeComparison {
	NativeValueRef left, right;
	OpCode operation;
	bool skipOnMatch;
	std::variant<NativeComparisonStrategy, NativeTaggedEquality, NativeStringSliceEquality> strategy{NativeComparisonStrategy::Kernel};
	constexpr NativeSlotAccess slots() const {
		if (const auto* slice = std::get_if<NativeStringSliceEquality>(&strategy)) {
			const i16 base = slice->callee;
			return {.reads = {base, i16(base + 1), i16(base + 2)}, .readsRange = {u32(base + 3), 1}};
		}
		return {.reads = {left, right, NATIVE_NO_OPERAND}};
	}
};

struct NativeCallSite : NativeExitOperands::Call {
	static constexpr auto terminalExit = NativeBlockExit::Call;
	NativeTagCheck calleeCheck = NativeTagCheck::Dynamic;
	constexpr NativeSlotAccess slots() const {
		return {.reads = {static_cast<i16>(callee), NATIVE_NO_OPERAND, NATIVE_NO_OPERAND},
			.writes = {callee, static_cast<u16>(std::max<int>(requested, 0)), requested < 0},
			.readsRange = {u32{callee} + 1u, static_cast<u16>(std::max<int>(supplied, 0)), supplied < 0}};
	}
};
struct NativeInlineEnter {
	u16 child;
	NativeExitOperands::Call call;
	u16 copied, padded; // Aliased arguments and missing nil formals.
	u16 continuation = 0; // Block in the caller, resolved with the region CFG.
	u32 closure = 0; // Exact KGC operand, or specialize on the prototype.
	// A nonnegative slot is the callee's SSA name at this block's entry.
	static constexpr NativeValueRef AtCall = -1, Proved = -2, Retained = -3; // Proved and still in the virtual frame's closure home.
	NativeValueRef guardSlot = AtCall;
	constexpr NativeSlotAccess slots() const {
		return {.reads = {static_cast<i16>(call.callee), NATIVE_NO_OPERAND, NATIVE_NO_OPERAND},
			.writes = {u32{call.callee} + 1u + copied, padded},
			.readsRange = {u32{call.callee} + 1u, copied}};
	}
};
struct NativeInlineReturn {
	NativeSlot result, first;
	u16 produced, received;
	bool open = false, takesAll = false;
	constexpr u16 copied() const { return std::min(produced, received); }
	constexpr NativeSlotAccess slots() const {
		return {.reads = {copied() ? static_cast<i16>(first) : NATIVE_NO_OPERAND, NATIVE_NO_OPERAND, NATIVE_NO_OPERAND},
			.writes = {result, received}, .readsRange = {first, copied()}};
	}
};

struct NativeVararg : NativeExitOperands::Vararg {
	constexpr NativeSlotAccess slots() const {
		return {.writes = {first, static_cast<u16>(std::max<int>(requested, 0)), requested < 0}};
	}
};

using NativeOperation = std::variant<
	NativeReplay, NativeJump, NativeClosingSlot, NativeMachineTrap, NativeForControl, NativeHalt, NativeInvalidOperand, NativeExceptionReturn, NativeReturnSite, NativeTableAllocation, NativeTemplateCopy, NativeSetList,
	NativeConcat, NativeConcatRange, NativeClosure, NativeLiteral, NativeConstantLoad, NativeMove, NativeForwardedLoad, NativeNot, NativeClearSlots, NativePoolRead,
	NativeLength, NativeIsNext, NativeTableIterator, NativeGlobalAccess, NativeUpvalueAccess, NativeControlAccess, NativeMemoryAccess,
	NativeTableAccess, NativeMissingIndex, NativeReferencedSlot, NativeArithmetic, NativeForLoop, NativeTruthBranch, NativeComparison, NativeCallSite, NativeInlineEnter, NativeInlineReturn, NativeVararg>;

struct NativeSlotType {
	NativeSlot slot;
	ValueTag tag;
};

} // namespace bmsx
