#pragma once

#include <algorithm>
#include <optional>
#include <span>
#include <vector>

#include "machine/cpu/jit/limits.h"
#include "machine/cpu/jit/exit_contract.h"
#include "machine/cpu/value.h"

namespace bmsx {

struct DecodedInstruction;

struct NativeBlockInstruction {
	const DecodedInstruction* decoded;
	u32 pc;
};

struct NativeRejectedFieldProof {
	u32 pc;
	ValueTag tag;
};

struct NativeImageConstant {
	u32 index;
	Value value;
};

struct NativeFieldGrowth {
	u32 pc;
	u8 extraHashSlots;
};

// Frame zero is the independent physical entry. Child slots have a fixed
// displacement in the same contiguous thread stack. A prototype-only
// frame may be entered with any instance; an exact frame guards its identity.
struct NativeInlineFramePlan {
	NativeFixedCallPlan target;
	u32 callPc, nextPc;
	u16 parent, base, depth, requested;
	NativeFrameTop callerTop{}; // Inherited suspended frame on a side trace.
	NativeClosureIdentity closure{};
};

// rec_idx_key observes a concrete own hash node. No heap/host pointer or
// decoded prediction is part of the compilation input.
struct NativeRecordedHashSlot {
	u32 count = 0, slot = 0;
};

struct NativeFieldLookup {
	StringId key;
	u32 predictionPc;
	i32 seed;
	NativeRecordedHashSlot hash{};
};

struct NativeTracePoint {
	u32 pc;
	u16 frame;
	u16 observation = 0; // 1-based in the opcode's observation arena.
	static constexpr u16 Literal = 0x8000; // GETUP: a value rather than a closed-cell address.
	static_assert(NATIVE_REGION_MAX_INSTRUCTIONS < Literal);
	const Value* literal(std::span<const Value> arena) const {
		return observation & Literal ? &arena[(observation & ~Literal) - 1] : nullptr;
	}
	void observeLiteral(std::vector<Value>& arena, Value value) {
		arena.push_back(value);
		observation = Literal | static_cast<u16>(arena.size());
	}
};

// Frozen image and profile inputs, separate from compilation topology.
struct NativeCompileSpecializations {
	std::span<const NativeRejectedFieldProof> rejectedFieldProofs{}; // sorted by PC
	std::span<const NativeImageConstant> imageConstants{}; // sorted by index
	std::span<const NativeFieldGrowth> fieldGrowth{}; // sorted by PC; nonzero prefix operands only
	std::span<const NativeInlineFramePlan> inlineFrames{};
	std::span<const NativeTracePoint> trace{};
	NativeTraceLink link = NativeTraceLink::NotRecorded;
	const NativeTraceSnapshot* parentSnapshot = nullptr;
	u16 inheritedFrames = 0;
	std::optional<u32> stopPc{};
	std::span<const NativeRecordedHashSlot> hashSlots{};
	std::span<const u32> closedCells{};
	std::span<const Value> literals{};
	NativeClosureIdentity rootClosure{}; // Late specialization of the physical frame (rec_upvalue).
};

// Mutable capture storage stays with the active compiler lane. In the worker
// lane the CPU fills it while Idle and the worker reads it while Compiling.
struct NativeCompileSpecializationBuffer {
	std::vector<NativeRejectedFieldProof> rejectedFieldProofs;
	std::vector<NativeImageConstant> imageConstants;
	std::vector<NativeFieldGrowth> fieldGrowth;
	std::vector<NativeInlineFramePlan> inlineFrames;
	std::vector<NativeTracePoint> trace;
	std::vector<NativeRecordedHashSlot> hashSlots;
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
		fieldGrowth.clear();
		inlineFrames.clear();
		trace.clear();
		hashSlots.clear();
		closedCells.clear(); literals.clear(); rootClosure = {};
		link = NativeTraceLink::NotRecorded;
		parentSnapshot = nullptr; inheritedFrames = 0; stopPc.reset();
	}
	NativeCompileSpecializations view() const {
		return {rejectedFieldProofs, imageConstants, fieldGrowth, inlineFrames, trace, link, parentSnapshot, inheritedFrames, stopPc, hashSlots, closedCells, literals, rootClosure};
	}
};

inline std::optional<Value> nativeImageConstant(std::span<const NativeImageConstant> constants, u32 index) {
	const auto found = std::ranges::lower_bound(constants, index, {}, &NativeImageConstant::index);
	if (found == constants.end() || found->index != index) return std::nullopt;
	return found->value;
}

struct NativeCompilationOptions {
	bool observesArithmetic = false;
	// All admitted source pages have directly backed read-only instructions.
	bool immutableSource = false;
};

// A bounded source run. Every run can resume a later execution grant;
// local generated edges retain proven live registers between runs.
struct NativeBlockSource {
	std::span<const NativeBlockInstruction> instructions;
	const DecodedInstruction* skippedInstruction = nullptr;
	u16 frame = 0;
};

} // namespace bmsx
