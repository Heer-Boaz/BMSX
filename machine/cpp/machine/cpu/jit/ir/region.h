#pragma once

#include "machine/cpu/jit/compilation_input.h"
#include "machine/cpu/jit/ir/backward_flow.h"
#include "machine/cpu/jit/ir/loop_values.h"
#include "machine/cpu/jit/ir/hash_refs.h"
#include "machine/cpu/jit/ir/array_refs.h"
#include "machine/cpu/jit/ir/operations.h"
#include "machine/cpu/jit/ir/type_propagation.h"
#include "machine/cpu/jit/ir/value_flow.h"

#include <limits>
#include <utility>
#include <vector>

namespace bmsx {

class NativeRegisterUses;

#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
enum class NativeAttempt : u8 { None, NewTable, Call, AssignField, Concat, ConcatRange };
#endif

// Compile-time description only. Publication materializes runtime sites and
// prediction storage after the IR has been optimized.
struct NativeIrExit {
	NativeBlockExit exit = NativeBlockExit::Continue;
	NativeExitOperands operands{};
	int cycles = 0;
	NativeFrameTop top{};
	u32 nextPc = 0;
	u32 currentPc = 0;
	u32 lastPc = 0;
	u16 frame = 0;
	bool hot = false; // A speculative load guarding this pre-instruction snapshot (trace_hotside).
};

// Rows can have distinct semantic and scalar exits. The remaining
// side exits belong to the block terminator.
using NativeIrSideExit = std::optional<u8>;
static_assert(3u * NATIVE_BLOCK_MAX_INSTRUCTIONS + 3u < std::numeric_limits<u8>::max());

using NativeIrReplayId = u16;

struct NativeInstruction {
	NativeOperation operation;
	NativeSlotAccess slots;
	NativeReferenceId newRef = 0; // Definition scheduled before this guest effect at its snapshot.
	u32 pc = 0;
	NativeIrSideExit slow{}, replay{};
	u8 width = 0;
	u16 baseCycles = 0; // A record adds its stores' charges.
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	NativeAttempt attempt = NativeAttempt::None;
#endif

	std::span<const i32> recordOperands() const {
		if (const auto* t = std::get_if<NativeTemplateCopy>(&operation); t && t->record)
			return std::span(t->record->operands).first(t->record->count);
		return {};
	}
	std::span<const NativeLoopInteger> rangeInputs() const {
		if (const auto* a = std::get_if<NativeTableAccess>(&operation); a && a->rangeGuard)
			return std::span(a->rangeGuard->operands).first(a->rangeGuard->checkProgress ? 2 : 1);
		return {};
	}
	explicit NativeInstruction(NativeOperation operation)
		: operation(std::move(operation)), slots(std::visit([](const auto& op) { return op.slots(); }, this->operation)) {}
};

struct NativeOwnFieldAddress {
	u8 definingRow;
	NativeValueRef receiver;
	u16 key;
	u8 home;
	std::optional<u8> lastUseRow{};
};

struct NativeIrBlock {
	enum Entry { Public, ParentSnapshot, Local } entry = Public;
	std::span<NativeInstruction> instructions;
	NativeBlockValues values{};
	NativeLoopInputs loop{};
	struct FieldParameters {
		std::span<const NativeRegionField> fields{};
		u8 valuesIn = 0, nodesIn = 0, valuesOut = 0, nodesOut = 0;
		u8 tagsIn = 0, definedValues = 0;
		std::array<u8, 2> edgeTagGuards{};
		std::array<NativeValueId, NATIVE_REGION_FIELD_HOMES> arguments{};
		std::array<std::optional<ValueTag>, NATIVE_REGION_FIELD_HOMES> types{};
	} fieldParams{};
	u16 arrayRefsIn = 0, arrayRefsOut = 0;
	unsigned tableRefsIn() const { return (unsigned(fieldParams.nodesIn) << NATIVE_OWN_FIELD_TEMPORARIES) | arrayRefsIn; }
	unsigned tableRefsOut() const { return (unsigned(fieldParams.nodesOut) << NATIVE_OWN_FIELD_TEMPORARIES) | arrayRefsOut; }
	NativeIrSideExit taken{};
	std::optional<u8> traceExit{}; // Opposite arm of a recorded comparison.
	// Primary and alternate successors within this region; size() is external.
	std::array<size_t, 2> successors{};
	// Admission at an installed entry has no completed predecessor. A
	// linked admission keeps the predecessor that already paid its charge.
	NativeIrReplayId entryReplay{};
	std::optional<NativeIrReplayId> closureReplay{};
	std::array<std::optional<NativeIrReplayId>, 2> edgeReplay{};
	// Only a single, bounded recorded path may borrow the entry grant.
	int grantPrefix = 0;
	std::optional<u8> groupEdge{};
	// The frame extent belongs to the recorded path, not to the current grant.
	NativeFrameTop entryTop{};
	NativeIrSideExit beforeFusedJump{};
	NativeIrSideExit completedCall{};
	bool nativeSuccessor = true;
	bool peeledLoopHeader = false;
	bool inlineBuiltin = false;
	std::span<const NativeSlotType> entryTypes{};
	std::array<bool, 2> provesSuccessorTypes{};
	NativeIrExit terminal{};
	u32 firstPc = 0;
	u16 frame = 0;
	NativeDeadSlots deadAfter{};
	// The fixed window this entry and all its same-frame successors use.
	u32 requiredSlots = 0;
	NativeTraceStack checkedStack{};
	u16 sourceWords = 0;
	u16 firstSideExit = 0, incoming = 0;
	bool issuedJump = false;
	u16 requiredCaptures = 0;
	u8 sideExitCount = 0;
	u8 entryAlignment = 0;
	bool hasFusedJump = false;
	u8 skippedWidth = 0, fusedJumpCycles = 0;
	std::span<const NativeOwnFieldAddress> ownFieldAddresses{};

	// A local checked reference and a region parameter are the same machine
	// operand. Only the proof of its extent differs.
	std::optional<NativeTableAccess::NodeHome> nodeOperand(const NativeTableAccess& op, size_t row) const {
		if (op.fieldNode) return op.fieldNode;
		if (!op.ownFieldAddress) return {};
		const auto& def = ownFieldAddresses[*op.ownFieldAddress];
		if (!def.lastUseRow) return {};
		return NativeTableAccess::NodeHome{def.home, row != def.definingRow};
	}

	std::optional<NativeValueId> outgoingValue(NativeValueRef lane) const;

	bool provesEntryTo(size_t target) const {
		return (provesSuccessorTypes[0] && successors[0] == target)
			|| (provesSuccessorTypes[1] && successors[1] == target);
	}
};

class NativeIrRegion {
public:
	void build(std::span<const NativeBlockSource> source, NativeRegisterUses& uses, bool cpuOwned = false,
		NativeCompilationOptions options = {}, NativeCompileSpecializations specializations = {}, std::span<const NativeInheritedValue> inherited = {});
	std::span<const NativeIrBlock> blocks() const { return m_blocks; }
	std::span<const NativeNewReference> newReferences() const { return m_newReferences; }
	std::span<const NativeInstruction> instructions() const { return m_instructions; }
	std::span<const NativeIrExit> sideExits() const { return m_sideExits; }
	std::span<const NativeIrExit> sideExits(const NativeIrBlock& block) const {
		return std::span(m_sideExits).subspan(block.firstSideExit, block.sideExitCount);
	}
	std::span<const NativeIrExit> admissionReplays() const { return m_admissionReplays; }
	std::span<const NativeRecordPlan> recordPlans() const { return m_records; }
	std::span<const NativeInlineFramePlan> inlineFrames() const { return m_inlineFrames; }
	size_t instructionCount() const { return m_instructions.size(); }

private:
	NativeBackwardFlow m_flow;
	NativeRegionValues m_values;
	NativeLoopValues m_loops;
	NativeTypePropagation m_types;
	std::vector<NativeInstruction> m_instructions;
	std::vector<NativeNewReference> m_newReferences;
	std::vector<NativeSlotType> m_entryTypes;
	std::vector<NativeIrBlock> m_blocks;
	std::vector<NativeIrExit> m_sideExits;
	std::vector<NativeIrExit> m_admissionReplays;
	std::vector<NativeRecordPlan> m_records;
	std::vector<u16> m_recordSources;
	std::vector<u32> m_recordEnds;
	std::vector<NativeOwnFieldAddress> m_ownFieldAddresses;
	NativeRecordedHashes m_hashes;
	NativeArrayLayouts m_arrays;
	std::vector<NativeArrayRange> m_ranges;
	struct NumericInduction {
		std::array<NativeValueId, 2> index; // Pre-roll and private PHI.
		NativeLoopInteger stop, step;
	};
	std::optional<NumericInduction> planNumericLoop(const NativeCompileSpecializations&);
	bool planArrayRanges(const NativeCompileSpecializations&, size_t indexed, const NumericInduction&);
	std::span<const NativeInlineFramePlan> m_inlineFrames;
	std::vector<NativeInlineFramePlan> m_loopFrames;
	bool unrollLoop(u16 inheritedFrames);
	void planLoopBindings();
	void foldStringRange(size_t first, const NativeBlockSource& source, NativeCompileSpecializations specs);
	void buildBlock(std::span<NativeInstruction> operations, bool cpuOwned, u16 frame, const NativeBlockSource* tail);
	void finalizeBlockExits(NativeIrBlock& block, std::span<const NativeImageConstant> constants, bool recorded);
	const NativeIrExit& completedEdge(const NativeIrBlock& block, size_t edge) const;
	void planAdmissionReplays(NativeCompileSpecializations specs);
	void planTraceStack(NativeCompileSpecializations);
	void planTraceProgress(NativeCompileSpecializations);
	void planFields(NativeIrBlock& block, NativeCompileSpecializations specializations);
	void truncateOwnFieldAddresses(NativeIrBlock& block);
	void planRecordConstructors(std::span<const NativeBlockSource>, NativeCompileSpecializations, bool recorded);
};

NativeOperation translateNativeOperation(const NativeSourceInstruction& source);
NativeOperation translateInlineOperation(const NativeBlockInstruction&, u16 frame, std::span<const NativeInlineFramePlan>, u16 child);
int nativeFrameSlotLimit(const NativeOperation&);
enum class NativeOperationFlow : u8 { Linear, Checkpoint, Terminal, LeavesNative };
NativeOperationFlow nativeOperationFlow(const NativeOperation& operation);
enum class NativeHeapEffect : u8 { None, ExistingElement, ClosedCellStore, Frame, Boundary };
NativeHeapEffect nativeHeapEffect(const NativeOperation& operation);
inline NativeHeapEffect nativeHeapEffect(const NativeInstruction& row) {
	return row.newRef ? NativeHeapEffect::Boundary : nativeHeapEffect(row.operation);
}
void planNativeHistoryWrites(NativeIrBlock& block);

} // namespace bmsx
