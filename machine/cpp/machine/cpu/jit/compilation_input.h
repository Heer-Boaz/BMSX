#pragma once

#include <algorithm>
#include <optional>
#include <span>
#include <vector>

#include "machine/cpu/jit/limits.h"
#include "machine/cpu/jit/exit_contract.h"
#include "machine/cpu/value.h"
#include "machine/cpu/table_layout.h"

namespace bmsx {

struct NativeSourceInstruction;

struct NativeRejectedFieldProof {
	u32 pc;
	ValueTag tag;
};

struct NativeImageConstant {
	u32 index;
	i16 byte; // Frozen only for a one-byte string literal consumed by a recorded range comparison.
	Value value;
	constexpr NativeImageConstant(u32 k = 0, Value v = {}, i16 b = -1) : index(k), byte(b), value(v) {}
};

// Frame zero is the independent physical entry. Child slots have a fixed
// displacement in the same contiguous thread stack. A prototype-only
// frame may be entered with any instance; an exact frame guards its identity.
struct NativeInlineFramePlan {
	NativeFixedCallPlan target;
	u32 callPc, nextPc;
	u16 parent, base, depth;
	i16 requested; // -1 takes all produced results.
	NativeFrameTop callerTop{}; // Inherited suspended frame on a side trace.
	NativeClosureIdentity closure{};
};

// rec_idx_key observes a concrete own hash node. No heap/host pointer or
// decoded prediction is part of the compilation input.
struct NativeRecordedHashSlot {
	u32 count = 0, slot = 0;
};

// One trace-owned chain of live probes, ending in a raw result (possibly absent). No table,
// metatable, node address or method value is retained by the trace.
struct NativePrototypeProbe {
	NativeRecordedHashSlot hit; // Link: __index slot. Leaf: field slot, or no slot for a nil result.
	u16 links = 0; // Terminal names its preceding links by extent, not by pointers.
	ValueTag tag = ValueTag::Table;
	bool emptyReceiver = false;
	// Terminal: a String's field is the entry of the system image's string
	// index, a static table, so `value` is the result whatever string it is.
	ValueTag receiverTag = ValueTag::Table;
	Value value = valueNil(); // Terminal: the result of a String receiver, or of a proved absence.
};

struct NativeFieldLookup {
	StringId key;
	NativeRecordedHashSlot hash{};
	u16 prototype = 0;
};

// Samples choose whether rec_idx_abc would record the stronger guard. They
// are not proofs and no sampled capacity or mutable limit enters native code.
struct NativeRecordedArray { u32 capacity; ValueTag element; };
struct NativeRecordedFor {
	ValueTag tag;
	bool ascending;
	// Only integer literal producers before the matching FORPREP can nominate
	// an immediate. A matching sample is not a proof at another public entry.
	static constexpr u8 KLimit = 1, KStep = 2;
	u8 initializers = 0;
	i32 limit = 0, step = 0;
};

struct NativeTraceObservation {
	u16 index = 0; // 1-based in the opcode's arena, or an inline root-relative stack slot.
	static constexpr u16 Prototype = 0x1000; // Fixed field: terminal probe, 1-based.
	// Only indexed opcodes use these bits: proof of a missing slot, not a nil-valued node.
	static constexpr u16 Absent = 0x8000, EmptyHash = 0x4000, Bare = 0x2000, NilStore = 0x1000;
	void observeAbsent(ValueTag key, bool empty, bool bare, bool nilStore) {
		index = Absent | (empty ? EmptyHash : 0) | (bare ? Bare : 0) | (nilStore ? NilStore : 0) | u8(key);
	}
	static constexpr u16 IdentityKey = 0x2000, Literal = 0x4000, OpenSlot = 0x8000;
	static_assert(NATIVE_REGION_MAX_INSTRUCTIONS < Prototype);
	void observeArray(std::vector<NativeRecordedArray>& arena, u32 capacity, ValueTag tag) {
		arena.push_back({capacity, tag});
		index = static_cast<u16>(arena.size());
	}
	const Value* literal(std::span<const Value> arena) const {
		return (index & (Literal | OpenSlot)) == Literal ? &arena[(index & ~Literal) - 1] : nullptr;
	}
	void observeLiteral(std::vector<Value>& arena, Value value) {
		arena.push_back(value);
		index = Literal | static_cast<u16>(arena.size());
	}
	std::optional<u16> openSlot() const {
		return index & OpenSlot ? std::optional<u16>(index & ~OpenSlot) : std::nullopt;
	}
	void observeOpenSlot(u16 slot) { index = OpenSlot | slot; }
};

struct NativeBlockInstruction {
	const NativeSourceInstruction* decoded;
	u32 pc;
	NativeTraceObservation observation{};
	u8 width = 1;
};

// Frozen image and profile inputs, separate from compilation topology.
struct NativeCompileSpecializations {
	std::span<const NativeRejectedFieldProof> rejectedFieldProofs{}; // sorted by PC
	std::span<const NativeImageConstant> imageConstants{}; // sorted by index
	std::span<const NativeInlineFramePlan> inlineFrames{};
	NativeTraceLink link = NativeTraceLink::NotRecorded;
	const NativeTraceSnapshot* parentSnapshot = nullptr;
	u16 inheritedFrames = 0;
	std::optional<u32> stopPc{};
	std::span<const NativeRecordedHashSlot> hashSlots{};
	std::span<const NativeRecordedArray> arrays{};
	std::span<const NativeRecordedFor> numericFors{};
	std::span<const u32> closedCells{};
	std::span<const Value> literals{};
	std::span<const NativePrototypeProbe> prototypeProbes{};
	NativeClosureIdentity rootClosure{}; // Late specialization of the physical frame (rec_upvalue).
	std::span<const TableTemplate> tableTemplates{}; // The executing image's, indexed by TDUP's ordinal.
};

// Mutable capture storage stays with the active compiler lane. In the worker
// lane the CPU fills it while Idle and the worker reads it while Compiling.
struct NativeCompileSpecializationBuffer {
	std::vector<NativeRejectedFieldProof> rejectedFieldProofs;
	std::vector<NativeImageConstant> imageConstants;
	std::vector<NativeInlineFramePlan> inlineFrames;
	std::vector<NativeRecordedHashSlot> hashSlots;
	std::vector<NativePrototypeProbe> prototypeProbes;
	std::span<const TableTemplate> tableTemplates; // Image-owned; the image outlives a pending compilation.
	std::vector<NativeRecordedArray> arrays;
	std::vector<NativeRecordedFor> numericFors;
	std::vector<u32> closedCells;
	std::vector<Value> literals;
	NativeClosureIdentity rootClosure{};
	NativeTraceLink link = NativeTraceLink::NotRecorded;
	const NativeTraceSnapshot* parentSnapshot = nullptr;
	u16 inheritedFrames = 0;
	std::optional<u32> stopPc{};

	void clear() {
		rejectedFieldProofs.clear();
		imageConstants.clear();
		inlineFrames.clear();
		hashSlots.clear(); prototypeProbes.clear(); arrays.clear(); numericFors.clear();
		closedCells.clear(); literals.clear(); rootClosure = {}; tableTemplates = {};
		link = NativeTraceLink::NotRecorded;
		parentSnapshot = nullptr; inheritedFrames = 0; stopPc.reset();
	}
	NativeCompileSpecializations view() const {
		return {rejectedFieldProofs, imageConstants, inlineFrames, link, parentSnapshot, inheritedFrames, stopPc, hashSlots, arrays, numericFors, closedCells, literals, prototypeProbes, rootClosure, tableTemplates};
	}
};

inline std::optional<Value> nativeImageConstant(std::span<const NativeImageConstant> constants, u32 index) {
	const auto found = std::ranges::lower_bound(constants, index, {}, &NativeImageConstant::index);
	if (found == constants.end() || found->index != index) return std::nullopt;
	return found->value;
}

struct NativeCompilationOptions {
	// All admitted source functions have directly backed read-only instructions.
	bool immutableSource = false;
	// The system's explicit cold preparation exposes the requested entry only.
	bool entryOnly = false;
};

// A recorded path can issue a paired JMP, skip it, or stop before it.
enum class NativePairedJump : u8 { Decoded, Issued, ResumeAtJump };

// Absolute VM slots dead on every continuation of a completed branch or inline return.
// Other (including suspended) frames are outside this interval.
struct NativeDeadSlots { u32 first = 0, end = 0; };

// A bounded source run. Recorded interiors are not dispatch entries.
struct NativeBlockSource {
	std::span<const NativeBlockInstruction> instructions;
	const NativeSourceInstruction* skippedInstruction = nullptr;
	u16 frame = 0;
	NativePairedJump jump = NativePairedJump::Decoded;
	NativeDeadSlots deadAfter{};
	u8 stringRange = 0; // 1-based position of a recorded string.sub feeding this comparison.
};

} // namespace bmsx
