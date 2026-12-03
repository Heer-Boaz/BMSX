#include "machine/cpu/jit/ir/region.h"
#include <bit>
#include "machine/cpu/jit/ir/liveness.h"
#include "machine/cpu/jit/ir/memory_values.h"
#include "machine/cpu/jit/ir/type_propagation.h"
#include "machine/cpu/jit/ir/value_flow.h"

#include <algorithm>
#include <numeric>
#include "machine/cpu/decoded_instruction.h"
#include "spec/blua32/cop0.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {
namespace {

struct OperationFlow {
	using Flow = NativeOperationFlow;
	Flow operator()(const auto&) const { return Flow::Linear; }
	Flow operator()(const auto& op) const requires requires { op.terminalExit; } { return Flow::Terminal; }
	Flow operator()(const NativeInlineEnter&) const { return Flow::Terminal; }
	Flow operator()(const NativeInlineReturn&) const { return Flow::Terminal; }
	Flow operator()(const NativeJump&) const { return Flow::Terminal; }
	Flow operator()(const NativeTruthBranch&) const { return Flow::Terminal; }
	Flow operator()(const NativeComparison&) const { return Flow::Terminal; }
	Flow operator()(const NativeReplay&) const { return Flow::LeavesNative; }

	Flow operator()(const NativeTableAccess&) const { return Flow::Linear; }
	Flow operator()(const NativeVararg& op) const { return op.requested == 0 ? Flow::Linear : Flow::Checkpoint; }
	Flow operator()(const NativeLength&) const { return Flow::Checkpoint; }
	// Direct backing access stays in the source group. Its existing guards
	// send MMIO, faults and watched code writes to an exact semantic exit.
	Flow operator()(const NativeMemoryAccess&) const { return Flow::Linear; }
	Flow operator()(const NativeUpvalueAccess& op) const {
		return op.access == NativeAccess::Write ? Flow::Checkpoint : Flow::Linear;
	}
	Flow operator()(const NativeControlAccess& op) const {
		switch (op.mode) {
		case NativeControlMode::ReadWord: case NativeControlMode::ReadZero: return Flow::Linear;
		case NativeControlMode::WriteWord: return op.field == COP0_STATUS ? Flow::Terminal : Flow::Checkpoint;
		case NativeControlMode::ConsumeWord: return Flow::Checkpoint;
		case NativeControlMode::ReadFault: case NativeControlMode::WriteSemantic: return Flow::LeavesNative;
		}
		BMSX_UNREACHABLE();
	}
};

struct NativeWindowExtent {
	const NativeSlotAccess& slots;
	bool cpuOwned;

	u32 operator()(const auto&) const { return slots.fixedExtent(); }
	u32 operator()(const auto& op) const requires requires { op.terminalExit; } { return cpuOwned ? slots.fixedExtent() : 0; }
	u32 operator()(const NativeReturnSite&) const { return 0; } // Only the receiving placement selects a source.
	u32 operator()(const NativeClosure&) const { return 0; } // CLOSURE admits its optional Bx register in the owner.
	u32 operator()(const NativeTableIterator& op) const { return op.ownsSkip() || cpuOwned ? slots.fixedExtent() : 0; }
	u32 operator()(const NativeVararg&) const { return 0; } // Placement admits its own range.
	u32 operator()(const NativeControlAccess& op) const {
		return op.mode == NativeControlMode::WriteSemantic ? 0 : slots.fixedExtent();
	}
	u32 operator()(const NativeCallSite& op) const {
		// The shared gate reads the callee. The return owner admits the
		// destination; only an in-region leaf also needs its arguments here.
		return cpuOwned ? u32{op.callee} + 1u : 0u;
	}
};

} // namespace

NativeOperationFlow nativeOperationFlow(const NativeOperation& operation) {
	return std::visit(OperationFlow{}, operation);
}

// Effects on a successful inline path, not on its semantic miss. In
// particular SETFIELD cannot insert, rehash, delete or invoke a metamethod
// and then fall through; those cases leave the region before the mutation.
NativeHeapEffect nativeHeapEffect(const NativeOperation& operation) {
	if (auto* table = std::get_if<NativeTableAccess>(&operation))
		return table->mode == NativeTableMode::Write ? NativeHeapEffect::ExistingElement : NativeHeapEffect::None;
	if (auto* global = std::get_if<NativeGlobalAccess>(&operation))
		return global->access == NativeAccess::Write ? NativeHeapEffect::Boundary : NativeHeapEffect::None;
	if (auto* memory = std::get_if<NativeMemoryAccess>(&operation))
		return memory->mode == NativeMemoryMode::Load ? NativeHeapEffect::None : NativeHeapEffect::Boundary;
	if (std::holds_alternative<NativeInlineEnter>(operation) || std::holds_alternative<NativeInlineReturn>(operation))
		return NativeHeapEffect::Frame;
	if (std::holds_alternative<NativeComparison>(operation) || std::holds_alternative<NativeJump>(operation)
		|| std::holds_alternative<NativeTruthBranch>(operation)) return NativeHeapEffect::None;
	return nativeOperationFlow(operation) == NativeOperationFlow::Linear ? NativeHeapEffect::None : NativeHeapEffect::Boundary;
}

void NativeIrRegion::build(std::span<const NativeBlockSource> sources, NativeRegisterUses& uses, bool cpuOwned,
	NativeCompilationOptions options, NativeCompileSpecializations specializations, std::span<const NativeInheritedValue> inherited) {
	m_blocks.clear();
	m_instructions.clear();
	m_entryTypes.clear();
	m_sideExits.clear();
	m_admissionReplays.clear();
	m_records.clear();
	m_ownFieldAddresses.clear();
	m_recordedBlocks.clear();
	size_t instructionCount = 0;
	for (const auto& source : sources) instructionCount += source.instructions.size();
	m_instructions.reserve(instructionCount);
	m_blocks.reserve(sources.size());
	size_t fixedReads = 0, fixedStores = 0;
	for (const auto& source : sources) {
		for (const auto& inst : source.instructions) {
			auto operation = specializations.inlineFrames.empty() ? translateNativeOperation(*inst.decoded)
				: translateInlineOperation(inst, source.frame, specializations.inlineFrames, specializations.inheritedFrames);
			if (auto* field = std::get_if<NativeTableAccess>(&operation); field && field->keyKind == NativeTableKey::Field) {
				if (field->readsFixedField()) ++fixedReads;
				else if (field->mode == NativeTableMode::Write) {
					++fixedStores;
					const auto hints = specializations.fieldGrowth;
					const auto hint = std::ranges::lower_bound(hints, inst.pc, {}, &NativeFieldGrowth::pc);
					if (hint != hints.end() && hint->pc == inst.pc) field->extraHashSlots = hint->extraHashSlots;
				}
			}
			if (const auto* load = std::get_if<NativeConstantLoad>(&operation)) {
				if (const auto constant = nativeImageConstant(specializations.imageConstants, load->index))
					operation = NativeLiteral{load->result, *constant};
			}
			m_instructions.emplace_back(std::move(operation));
		}
	}
	// Each fixed read or store can define one node address. Keep the
	// backing buffer stable while the blocks borrow their address ranges.
	m_ownFieldAddresses.reserve(fixedReads + fixedStores);
	size_t first = 0;
	for (const auto& source : sources) {
		const size_t count = source.instructions.size();
		auto operations = std::span(m_instructions).subspan(first, count);
		first += count;

		const size_t firstEntry = m_blocks.size();
		size_t segment = 0;
		for (size_t index = 0; index < count; ++index) {
			const bool last = index + 1 == count;
			if (!last && nativeOperationFlow(operations[index].operation) == NativeOperationFlow::Linear) continue;
			const size_t length = index - segment + 1;
			const NativeBlockSource slice{source.instructions.subspan(segment, length),
				last ? source.skippedInstruction : nullptr, source.frame};
			buildBlock(slice, operations.subspan(segment, length), cpuOwned);
			segment = index + 1;
		}
		u16 coveredWords = 0;
		// Source dependencies cover only this physical run, including
		// compiler-created continuation entries and any fused following word.
		for (size_t index = m_blocks.size(); index-- > firstEntry;) {
			coveredWords += m_blocks[index].sourceWords;
			m_blocks[index].sourceWords = coveredWords;
		}
	}

	// Emission order can differ from guest address order. Only a published
	// entry at the exact PC is a local successor.
	std::array<u16, DECODED_PAGE_WORDS * NATIVE_VERSION_REGION_MAX_PAGES> byAddress;
	const auto directory = std::span(byAddress).first(m_blocks.size());
	std::iota(directory.begin(), directory.end(), u16{0});
	const auto key = [&](u16 i) { return std::pair{m_blocks[i].frame, m_blocks[i].firstPc}; };
	std::ranges::sort(directory, {}, key);
	const auto entryFor = [&](u16 frame, u32 pc) -> size_t {
		const auto at = std::pair{frame, pc};
		const auto entry = std::ranges::lower_bound(directory, at, {}, key);
		return entry != directory.end() && key(*entry) == at ? *entry : m_blocks.size();
	};
	for (auto& block : m_blocks) {
		block.entry = specializations.parentSnapshot ? (&block == m_blocks.data() ? NativeIrBlock::ParentSnapshot : NativeIrBlock::Local)
			: block.frame ? NativeIrBlock::Local : NativeIrBlock::Public;
		auto& final = block.instructions.back();
		if (auto* entry = std::get_if<NativeInlineEnter>(&final.operation)) {
			const auto& frame = specializations.inlineFrames[entry->child - 1];
			block.successors = {entryFor(entry->child, frame.target.entryPc), m_blocks.size()};
			block.terminal.nextPc = frame.target.entryPc;
			entry->continuation = static_cast<u16>(entryFor(frame.parent, frame.nextPc));
			continue;
		}
		if (std::holds_alternative<NativeInlineReturn>(final.operation)) {
			const auto& frame = specializations.inlineFrames[block.frame - 1];
			block.successors = {entryFor(frame.parent, frame.nextPc), m_blocks.size()};
			block.terminal.nextPc = frame.nextPc;
			continue;
		}
		const auto entryForPc = [&](u32 pc) { return entryFor(block.frame, pc); };
		size_t alternate = m_blocks.size();
		if (block.nativeSuccessor) {
			if (const auto* branch = std::get_if<NativeTruthBranch>(&final.operation))
				alternate = entryForPc(branch->target);
			else if (block.skippedWidth != 0)
				alternate = entryForPc(final.pc + (u32{final.width} + block.skippedWidth) * INSTRUCTION_BYTES);
		}
		block.successors = {
			block.nativeSuccessor || block.inlineBuiltin ? entryForPc(block.terminal.nextPc) : m_blocks.size(),
			alternate,
		};
		block.inlineBuiltin &= block.successors[0] != m_blocks.size();
	}
	// Compare against the ordered instructions, not per-PC branch heat.
	// A fused comparison owns its issued JMP as well.
	const auto trace = specializations.trace;
	for (size_t cursor = 0; cursor < trace.size();) {
		const auto at = trace[cursor];
		const size_t index = entryFor(at.frame, at.pc);
		if (index == m_blocks.size()) { ++cursor; continue; }
		auto& block = m_blocks[index];
		size_t count = 0;
		while (count < block.instructions.size() && cursor < trace.size()
			&& trace[cursor].frame == at.frame && trace[cursor].pc == block.instructions[count].pc) {
			if (const auto observed = trace[cursor].observation) {
				auto& op = block.instructions[count].operation;
				if (auto* field = std::get_if<NativeTableAccess>(&op)) {
					field->hash = specializations.hashSlots[observed - 1];
					field->predictedSlot = static_cast<i32>(field->hash.slot);
				} else if (auto* up = std::get_if<NativeUpvalueAccess>(&op)) {
					if (const auto* value = trace[cursor].literal(specializations.literals)) op = NativeLiteral{up->slot, *value};
					else up->closedCell = specializations.closedCells[observed - 1];
				}
			}
			++count; ++cursor;
		}
		block.recordedRows = static_cast<u8>(count);
		m_recordedBlocks.push_back(static_cast<u16>(index));
		if (count != block.instructions.size()) continue;
		const auto& last = block.instructions.back();
		const u32 followingPc = last.pc + u32{last.width} * INSTRUCTION_BYTES;
		const bool issuedJump = block.hasFusedJump && cursor < trace.size() && trace[cursor].frame == at.frame
			&& trace[cursor].pc == followingPc;
		if (issuedJump) ++cursor;
		const bool nextKnown = cursor < trace.size() || specializations.stopPc.has_value() || specializations.link == NativeTraceLink::Loop;
		const u32 nextPc = cursor < trace.size() ? trace[cursor].pc : specializations.stopPc.value_or(trace.front().pc);
		const auto* branch = std::get_if<NativeTruthBranch>(&last.operation);
		if (block.skippedWidth || (branch && branch->target != block.terminal.nextPc)) {
			// rec_comp_fixup: the other successor is a real exit even
			// if a different instruction encountered its PC on this trace.
			if (!nextKnown) block.successors.fill(m_blocks.size());
			else {
				// Recording can stop at an independently compiled JMP, before
				// issuing it. That is fallthrough, not a skipped paired JMP.
				const bool alternate = block.hasFusedJump ? !issuedJump && nextPc != followingPc : nextPc != block.terminal.nextPc;
				block.traceExit = !alternate;
				block.successors[!alternate] = m_blocks.size();
			}
		}
	}
	if (specializations.parentSnapshot) {
		// A repeated head ends this recording. It is not a new loop root
		// with a public/register-independent PHI entry.
		for (size_t i = 0; i < m_blocks.size(); ++i)
			for (auto& target : m_blocks[i].successors) if (target <= i) target = m_blocks.size();
	}
	m_loops.plan(m_blocks);
	m_values.build(m_blocks, instructionCount, specializations.imageConstants, fixedReads + fixedStores, inherited);
	m_loops.bindFields(m_blocks, specializations.imageConstants, fixedReads);
	for (auto& block : m_blocks) planFields(block, specializations);
	m_flow.reset(m_blocks, [](const auto& b) { return b.successors; });
	uses.analyze(m_blocks, m_flow);
	m_types.specializeRegion(m_blocks, uses, m_entryTypes, specializations.imageConstants, options.observesArithmetic);
	for (auto& block : m_blocks) {
		auto& final = block.instructions.back();
		if (const auto* branch = std::get_if<NativeTruthBranch>(&final.operation);
			branch && branch->sourceTruthy) {
			const bool taken = *branch->sourceTruthy == branch->takeOnTruthy;
			const auto target = block.successors[taken];
			// A proven branch is now a single unconditional edge.
			if (block.traceExit == taken) block.traceExit = 0;
			else block.traceExit.reset();
			const bool proven = block.provesEntryTo(target);
			if (taken) block.terminal.nextPc = branch->target;
			final.operation = NativeJump{block.terminal.nextPc};
			final.slots = {};
			block.successors = {target, m_blocks.size()};
			block.provesSuccessorTypes = {proven, false};
			block.fieldParams.edgeTagGuards = {block.fieldParams.edgeTagGuards[taken], 0};
		}
		if (auto* enter = std::get_if<NativeInlineEnter>(&final.operation); enter && enter->closure) {
			enter->constantCallee = block.values.literal(m_instructions,
				block.values.rows[block.instructions.size() - 1].inputs[0]) == valueClosure(enter->closure);
		}
		finalizeBlockExits(block, block.frame ? specializations.inlineFrames[block.frame - 1].base : 0);
		if (const auto* enter = std::get_if<NativeInlineEnter>(&block.instructions.back().operation)) {
			block.terminal.frame = enter->child;
			block.terminal.top = NativeFrameTop::placed(enter->copied);
		} else if (const auto* ret = std::get_if<NativeInlineReturn>(&block.instructions.back().operation)) {
			block.terminal.frame = specializations.inlineFrames[block.frame - 1].parent;
			const int callerBase = block.terminal.frame ? specializations.inlineFrames[block.terminal.frame - 1].base : 0;
			block.terminal.top = NativeFrameTop::placed(ret->result - callerBase + ret->requested);
			block.terminal.cycles += ret->requested;
		}
		planNativeHistoryWrites(block);
		// An independent entry reconstructs an incoming field from its table.
		// Forwarding removed the original slot read, not this window requirement.
		for (unsigned fields = block.fieldParams.valuesIn | block.fieldParams.nodesIn; fields; fields &= fields - 1)
			block.requiredSlots = std::max(block.requiredSlots, u32{block.fieldParams.fields[std::countr_zero(fields)].receiver} + 1u);
		for (const auto& type : block.entryTypes)
			block.requiredSlots = std::max(block.requiredSlots, u32{type.slot} + 1u);
		for (const auto& instruction : block.instructions) {
			block.requiredSlots = std::max(block.requiredSlots,
				std::visit(NativeWindowExtent{instruction.slots, cpuOwned}, instruction.operation));
			if (const auto* access = std::get_if<NativeUpvalueAccess>(&instruction.operation))
				block.requiredCaptures = std::max(block.requiredCaptures, static_cast<u16>(access->capture + 1u));
		}
		if (block.completedCall)
			block.requiredSlots = std::max(block.requiredSlots, block.instructions.back().slots.fixedExtent());
	}
	NativeMemoryValues::finishRegion(m_blocks, m_flow);
	// Reuse a successful load's alignment only for the same, unmodified
	// address value and equivalent byte-displacement residue. An independent
	// entry retains its own effective-address check.
	for (size_t target = 1; target < m_blocks.size(); ++target) {
		const auto& previous = m_blocks[target - 1];
		if (previous.successors[0] != target || !previous.nativeSuccessor) continue;
		const auto* from = std::get_if<NativeMemoryAccess>(&previous.instructions.back().operation);
		auto& next = m_blocks[target];
		const auto* to = std::get_if<NativeMemoryAccess>(&next.instructions.front().operation);
		if (!from || !to || from->mode != NativeMemoryMode::Load
			|| from->address != to->address || to->address < 0 || from->slot == to->address) continue;
		const auto mask = MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[static_cast<size_t>(to->format)];
		if (mask <= MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[static_cast<size_t>(from->format)]
			&& ((from->displacement - to->displacement) & mask) == 0)
			next.entryAlignment = mask;
	}
	for (size_t i = 0; i < m_blocks.size(); ++i)
		for (const auto target : m_blocks[i].successors) if (target < m_blocks.size()) {
			++m_blocks[target].incoming;
			if (target != i + 1) m_blocks[target].entryAlignment = 0;
		}
	if (!specializations.hashSlots.empty() && !m_hashes.plan(m_blocks, m_recordedBlocks, instructionCount, specializations.hashSlots.size())) {
		m_blocks.clear(); // Decline this recording before lowering/publication.
		return;
	}
	// Slot admission follows one activation, including the code *after*
	// a call. SSA and liveness follow execution through the actual callee.
	const auto windowEdges = [&](const NativeIrBlock& block) -> std::array<size_t, 2> {
		const auto& last = block.instructions.back().operation;
		if (const auto* enter = std::get_if<NativeInlineEnter>(&last)) return {enter->continuation, m_blocks.size()};
		if (std::holds_alternative<NativeInlineReturn>(last)) return {m_blocks.size(), m_blocks.size()};
		return block.successors;
	};
	const bool inlining = !specializations.inlineFrames.empty();
	if (inlining) m_flow.reset(m_blocks, windowEdges);
	m_flow.solve([&](size_t index) {
		auto& block = m_blocks[index];
		const auto slots = block.requiredSlots;
		const auto captures = block.requiredCaptures;
		for (const auto target : inlining ? windowEdges(block) : block.successors) {
			if (target == m_blocks.size()) continue;
			const auto& successor = m_blocks[target];
			block.requiredSlots = std::max(block.requiredSlots, successor.requiredSlots);
			block.requiredCaptures = std::max(block.requiredCaptures, successor.requiredCaptures);
		}
		return slots != block.requiredSlots || captures != block.requiredCaptures;
	});
	if (inlining || specializations.parentSnapshot) planTraceStack(specializations);
	if (!m_recordedBlocks.empty()) planTraceProgress(specializations);
	planAdmissionReplays(specializations);
	if (options.immutableSource) {
		const auto end = std::ranges::partition_point(directory, [&](u16 i) { return !m_blocks[i].frame; });
		planRecordConstructors(directory.first(end - directory.begin()), specializations.imageConstants);
	}
}

} // namespace bmsx
