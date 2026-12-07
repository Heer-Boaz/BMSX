#include "machine/cpu/jit/ir/region.h"
#include <bit>
#include "machine/cpu/jit/ir/liveness.h"
#include "machine/cpu/jit/ir/memory_values.h"
#include "machine/cpu/jit/ir/type_propagation.h"
#include "machine/cpu/jit/ir/value_flow.h"

#include <algorithm>
#include <numeric>
#include "machine/cpu/jit/native_instruction.h"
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
	Flow operator()(const NativeIsNext&) const { return Flow::Terminal; }
	Flow operator()(const NativeClosingSlot&) const { return Flow::Checkpoint; }
	Flow operator()(const NativeMachineTrap&) const { return Flow::Terminal; }
	Flow operator()(const NativeForControl&) const { return Flow::Terminal; }
	Flow operator()(const NativeForLoop&) const { return Flow::Terminal; }
	Flow operator()(const NativeTruthBranch&) const { return Flow::Terminal; }
	Flow operator()(const NativeComparison&) const { return Flow::Terminal; }
	Flow operator()(const NativeReplay&) const { return Flow::LeavesNative; }

	Flow operator()(const NativeTableAccess&) const { return Flow::Linear; }
	Flow operator()(const NativeVararg& op) const { return op.requested == 0 ? Flow::Linear : Flow::Checkpoint; }
	Flow operator()(const NativeTableAllocation&) const { return Flow::Checkpoint; }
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
	u32 operator()(const NativeTableAllocation& table) const {
		return table.record ? table.record->requiredSlots : slots.fixedExtent();
	}
	u32 operator()(const NativeInlineEnter& op) const {
		// Copied argument slots belong to the caller; missing formals are
		// in the child extent admitted by the trace stack check.
		return u32{op.call.callee} + 1u + op.copied;
	}
	u32 operator()(const NativeReturnSite&) const { return 0; } // Only the receiving placement selects a source.
	u32 operator()(const NativeClosure&) const { return 0; } // CLOSURE admits its optional Bx register in the owner.
	u32 operator()(const NativeTableIterator& op) const { return op.ownsSkip() || cpuOwned ? slots.fixedExtent() : 0; }
	u32 operator()(const NativeVararg&) const { return 0; } // Placement admits its own range.
	u32 operator()(const NativeComparison& op) const {
		if (const auto* slice = std::get_if<NativeStringSliceEquality>(&op.strategy)) return slice->required;
		return slots.fixedExtent();
	}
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

// Effects on the continuing path, not on a guard's out-of-line continuation.
// The separately scheduled NEWREF is a structural mutation before HSTORE.
NativeHeapEffect nativeHeapEffect(const NativeOperation& operation) {
	if (auto* slot = std::get_if<NativeReferencedSlot>(&operation))
		return slot->write ? NativeHeapEffect::ExistingElement : NativeHeapEffect::None;
	if (auto* table = std::get_if<NativeTableAccess>(&operation))
		return table->mode == NativeTableMode::Write ? NativeHeapEffect::ExistingElement : NativeHeapEffect::None;
	// SETUP leaves before an open-cell write. Its continuing path changes
	// the contents of a closed capture, not any previously loaded table.
	if (auto* up = std::get_if<NativeUpvalueAccess>(&operation))
		return up->access == NativeAccess::Write ? NativeHeapEffect::ClosedCellStore : NativeHeapEffect::None;
	if (auto* global = std::get_if<NativeGlobalAccess>(&operation))
		return global->access == NativeAccess::Write ? NativeHeapEffect::Boundary : NativeHeapEffect::None;
	if (auto* memory = std::get_if<NativeMemoryAccess>(&operation))
		return memory->mode == NativeMemoryMode::Load ? NativeHeapEffect::None : NativeHeapEffect::Boundary;
	if (std::holds_alternative<NativeInlineEnter>(operation) || std::holds_alternative<NativeInlineReturn>(operation))
		return NativeHeapEffect::Frame;
	if (std::holds_alternative<NativeComparison>(operation) || std::holds_alternative<NativeJump>(operation)
		|| std::holds_alternative<NativeIsNext>(operation) || std::holds_alternative<NativeForLoop>(operation) || std::holds_alternative<NativeTruthBranch>(operation)) return NativeHeapEffect::None;
	return nativeOperationFlow(operation) == NativeOperationFlow::Linear ? NativeHeapEffect::None : NativeHeapEffect::Boundary;
}

void NativeIrRegion::build(std::span<const NativeBlockSource> sources, NativeRegisterUses& uses, bool cpuOwned,
	NativeCompilationOptions options, NativeCompileSpecializations specializations, std::span<const NativeInheritedValue> inherited) {
	m_blocks.clear();
	m_instructions.clear();
	m_newReferences.clear();
	m_entryTypes.clear();
	m_sideExits.clear();
	m_admissionReplays.clear();
	m_records.clear();
	m_recordSources.clear();
	m_recordEnds.clear();
	m_ranges.clear();
	m_ownFieldAddresses.clear();
	const bool recorded = specializations.link != NativeTraceLink::NotRecorded;
	size_t instructionCount = 0;
	for (const auto& source : sources) instructionCount += source.instructions.size();
	m_instructions.reserve(instructionCount);
	m_blocks.reserve(sources.size());
	size_t fixedReads = 0, fixedStores = 0, indexed = 0;
	bool stackCapture = false;
	if (options.immutableSource && cpuOwned) planRecordConstructors(sources, specializations, recorded);
	size_t recordIndex = 0, skipFields = 0;
	for (size_t i = 0; i < sources.size(); ++i) {
		auto source = sources[i];
		if (skipFields) {
			const auto drop = std::min(skipFields, source.instructions.size());
			skipFields -= drop;
			source.instructions = source.instructions.subspan(drop);
			if (source.instructions.empty()) continue;
			if (source.stringRange) source.stringRange -= drop;
		}
		const size_t first = m_instructions.size();
		const u16 child = i + 1 < sources.size() && sources[i + 1].frame > source.frame ? sources[i + 1].frame : 0;
		for (const auto& inst : source.instructions) {
			NativeReferenceId newRef = 0;
			auto operation = specializations.inlineFrames.empty() ? translateNativeOperation(*inst.decoded)
				: translateInlineOperation(inst, source.frame, specializations.inlineFrames, &inst == &source.instructions.back() ? child : 0);
			if (const auto observed = inst.observation.index) {
				if (auto* field = std::get_if<NativeTableAccess>(&operation)) {
					if (observed & NativeTraceObservation::Absent) {
						const NativeIndexOperands operands{field->value, field->receiver, field->key, field->keyKind, field->mode == NativeTableMode::Write};
						const NativeAbsentKey guard{static_cast<ValueTag>(observed & 0xff), bool(observed & NativeTraceObservation::EmptyHash), bool(observed & NativeTraceObservation::Bare)};
						if (operands.write && !(observed & NativeTraceObservation::NilStore)) {
							m_newReferences.push_back({field->receiver, field->key, field->keyKind, guard});
							newRef = static_cast<NativeReferenceId>(m_newReferences.size());
							operation = NativeReferencedSlot{operands, newRef};
						} else operation = NativeMissingIndex{operands, guard};
					} else if (field->keyKind == NativeTableKey::Field) {
						if (observed & NativeTraceObservation::Prototype) {
							if (nativeImageConstant(specializations.imageConstants, field->key)) {
								field->prototype = observed & ~NativeTraceObservation::Prototype;
								const auto& probe = specializations.prototypeProbes[field->prototype - 1];
								field->resultTag = probe.tag;
								field->receiverTag = probe.receiverTag;
							}
						} else {
							field->hash = specializations.hashSlots[observed - 1];
						}
					} else if (observed & NativeTraceObservation::IdentityKey) {
						field->identityTag = static_cast<ValueTag>(observed & ~NativeTraceObservation::IdentityKey);
					} else {
						field->recordedArray = observed;
						if (field->mode != NativeTableMode::Write) field->resultTag = specializations.arrays[observed - 1].element;
					}
				} else if (auto* loop = std::get_if<NativeForLoop>(&operation)) {
					loop->recorded = specializations.numericFors[observed - 1];
					loop->tag = loop->recorded.tag;
				} else if (auto* up = std::get_if<NativeUpvalueAccess>(&operation)) {
					if (const auto slot = inst.observation.openSlot()) {
						stackCapture = true;
						const bool store = up->access == NativeAccess::Write;
						operation = NativeMove{.result = store ? *slot : up->slot, .source = static_cast<NativeValueRef>(store ? up->slot : *slot),
							.conversion = ValueMoveKind::Copy, .capture = NativeMove::Capture{up->capture, store}};
					} else if (const auto* value = inst.observation.literal(specializations.literals)) operation = NativeLiteral{up->slot, *value};
					else up->closedCell = specializations.closedCells[observed - 1];
				}
			} else if (const auto* loop = std::get_if<NativeForLoop>(&operation)) {
				operation = NativeForControl{loop->target, loop->base, false};
			}
			if (auto* field = std::get_if<NativeTableAccess>(&operation)) {
				if (field->keyKind != NativeTableKey::Field) ++indexed;
				else if (field->readsFixedField()) ++fixedReads;
				else if (field->mode == NativeTableMode::Write) ++fixedStores;
			}
			if (const auto* load = std::get_if<NativeConstantLoad>(&operation)) {
				if (const auto constant = nativeImageConstant(specializations.imageConstants, load->index))
					operation = NativeLiteral{load->result, *constant};
			}
			auto& row = m_instructions.emplace_back(std::move(operation));
			row.newRef = newRef;
			row.pc = inst.pc;
			row.width = 1;
			row.baseCycles = inst.decoded->baseCycles;
			if (recordIndex < m_recordSources.size() && m_recordSources[recordIndex] == i && &inst == &source.instructions.back()) {
				const auto& record = m_records[recordIndex];
				auto& allocation = std::get<NativeTableAllocation>(row.operation);
				allocation.record = &record;
				++recordIndex;
				allocation.issueWords = row.width;
				row.width = static_cast<u8>((record.nextPc - row.pc) / INSTRUCTION_BYTES);
				row.baseCycles += record.count * BASE_CYCLES[u8(OpCode::SETFIELD)];
				if (recorded) skipFields = record.count;
			}
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
			switch (static_cast<OpCode>(inst.decoded->op)) {
			case OpCode::NEWT: row.attempt = NativeAttempt::NewTable; break;
			case OpCode::CALL: row.attempt = NativeAttempt::Call; break;
			case OpCode::SETFIELD: row.attempt = NativeAttempt::AssignField; break;
			case OpCode::CONCAT: row.attempt = NativeAttempt::Concat; break;
			case OpCode::CONCATN: row.attempt = NativeAttempt::ConcatRange; break;
			default: break;
			}
#endif
		}
		if (source.stringRange) foldStringRange(first, source, specializations);
		auto operations = std::span(m_instructions).subspan(first);
		const size_t count = operations.size();

		const size_t firstEntry = m_blocks.size();
		size_t segment = 0;
		for (size_t index = 0; index < count; ++index) {
			const bool last = index + 1 == count;
			if (!last && nativeOperationFlow(operations[index].operation) == NativeOperationFlow::Linear
				&& (m_recordEnds.empty() || !std::ranges::binary_search(m_recordEnds, operations[index + 1].pc))) continue;
			const size_t length = index - segment + 1;
			buildBlock(operations.subspan(segment, length), cpuOwned, source.frame, last ? &source : nullptr);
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

	// Index physical PCs in each virtual frame; a recorded root and a side
	// are already in execution order. Only their head admits external state.
	std::array<u16, NATIVE_REGION_MAX_INSTRUCTIONS> byAddress;
	const auto directory = std::span(byAddress).first(m_blocks.size());
	std::iota(directory.begin(), directory.end(), u16{0});
	const auto key = [&](u16 i) { return std::pair{m_blocks[i].frame, m_blocks[i].firstPc}; };
	if (!recorded) std::ranges::sort(directory, {}, key);
	const auto entryFor = [&](u16 frame, u32 pc) -> size_t {
		const auto at = std::pair{frame, pc};
		const auto entry = std::ranges::lower_bound(directory, at, {}, key);
		return entry != directory.end() && key(*entry) == at ? *entry : m_blocks.size();
	};
	std::array<NativeInlineEnter*, NATIVE_INLINE_DEPTH> calls{};
	const bool closesLoop = specializations.link == NativeTraceLink::Loop;
	for (size_t i = 0; i < m_blocks.size(); ++i) {
		auto& block = m_blocks[i];
		const size_t next = (i + 1 == m_blocks.size() && closesLoop) ? 0 : i + 1;
		// Static entries form a CFG. A trace consumes only the next
		// recorded occurrence, or its own head at the end of a complete lap.
		const auto successor = [&](u16 frame, u32 pc) {
			if (!recorded) return entryFor(frame, pc);
			return next < m_blocks.size() && m_blocks[next].frame == frame && m_blocks[next].firstPc == pc ? next : m_blocks.size();
		};
		if (recorded) block.entry = i ? NativeIrBlock::Local
			: specializations.parentSnapshot ? NativeIrBlock::ParentSnapshot : NativeIrBlock::Public;
		else if (options.entryOnly && i) block.entry = NativeIrBlock::Local;
		auto& final = block.instructions.back();
		if (auto* enter = std::get_if<NativeInlineEnter>(&final.operation)) {
			const auto& frame = specializations.inlineFrames[enter->child - 1];
			block.successors = {successor(enter->child, frame.target.entryPc), m_blocks.size()};
			block.terminal.nextPc = frame.target.entryPc;
			enter->continuation = static_cast<u16>(m_blocks.size());
			calls[frame.depth - 1] = enter;
			continue;
		}
		if (std::holds_alternative<NativeInlineReturn>(final.operation)) {
			const auto& frame = specializations.inlineFrames[block.frame - 1];
			block.successors = {successor(frame.parent, frame.nextPc), m_blocks.size()};
			block.terminal.nextPc = frame.nextPc;
			if (auto* enter = std::exchange(calls[frame.depth - 1], nullptr)) enter->continuation = static_cast<u16>(block.successors[0]);
			continue;
		}
		const auto* branch = std::get_if<NativeTruthBranch>(&final.operation);
		const auto* loop = std::get_if<NativeForLoop>(&final.operation);
		const auto* control = std::get_if<NativeForControl>(&final.operation);
		const auto* isNext = std::get_if<NativeIsNext>(&final.operation);
		const u32 target = branch ? branch->target : loop ? loop->target : control ? control->target : isNext ? isNext->target : block.terminal.nextPc;
		size_t alternate = m_blocks.size();
		if (block.nativeSuccessor) {
			if (branch || loop || control || isNext) alternate = successor(block.frame, target);
			else if (block.skippedWidth) alternate = successor(block.frame, final.pc + (u32{final.width} + block.skippedWidth) * INSTRUCTION_BYTES);
		}
		block.successors = {
			block.nativeSuccessor || block.inlineBuiltin ? successor(block.frame, block.terminal.nextPc) : m_blocks.size(),
			alternate,
		};
		block.inlineBuiltin &= block.successors[0] != m_blocks.size();
		if (recorded && (block.skippedWidth || target != block.terminal.nextPc)
			&& (next < m_blocks.size() || specializations.stopPc)) {
			// rec_comp_fixup: guard the unrecorded arm even for coincident
			// destinations. An issued fused JMP has its own debit.
			const u32 nextPc = next < m_blocks.size() ? m_blocks[next].firstPc : *specializations.stopPc;
			const bool tookAlternate = block.hasFusedJump ? !block.issuedJump : nextPc != block.terminal.nextPc;
			block.traceExit = !tookAlternate;
			block.successors[!tookAlternate] = m_blocks.size();
		}
	}
	m_loops.plan(m_blocks);
	m_inlineFrames = specializations.inlineFrames;
	const bool peeled = closesLoop && unrollLoop(specializations.inheritedFrames);
	specializations.inlineFrames = m_inlineFrames;
	const size_t fieldSites = (fixedReads + fixedStores) * (peeled ? 2 : 1);
	m_ownFieldAddresses.reserve(fieldSites);
	m_values.build(m_blocks, m_instructions, m_newReferences, specializations.imageConstants, fieldSites, inherited, peeled, specializations.indexKey);
	if (peeled && (stackCapture || !m_inlineFrames.empty())) planLoopBindings();
	// Only the self-linked trace has a real pre-roll to define its field
	// arguments. Independent CFG entries still import their closed fields.
	if (!peeled) m_loops.bindFields(m_blocks, specializations.imageConstants, fixedReads);
	for (auto& block : m_blocks) planFields(block, specializations);
	m_flow.reset(m_blocks, [](const auto& b) { return b.successors; });
	uses.analyze(m_blocks, m_flow);
	m_types.specializeRegion(m_blocks, uses, m_entryTypes, specializations.imageConstants);
	const auto induction = peeled && !specializations.numericFors.empty() ? planNumericLoop(specializations) : std::nullopt;
	for (size_t i = 0; i < m_blocks.size(); ++i) {
		auto& block = m_blocks[i];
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
		if (auto* enter = std::get_if<NativeInlineEnter>(&final.operation); enter && enter->guardSlot == NativeInlineEnter::AtCall) {
			const auto callee = block.values.rows.back().inputs[0];
			if (enter->closure && block.values.literal(m_instructions, callee) == valueClosure(enter->closure))
				enter->guardSlot = NativeInlineEnter::Proved;
			else if (block.instructions.size() > 1 && callee.site == block.values.parameterSite && callee.lane >= 0
				&& std::ranges::all_of(block.instructions.first(block.instructions.size() - 1), [](const auto& row) {
					// Argument preparation has not committed a heap/device effect.
					return nativeHeapEffect(row) == NativeHeapEffect::None
						&& !std::holds_alternative<NativeMemoryAccess>(row.operation) && !std::holds_alternative<NativeControlAccess>(row.operation);
				})) {
				enter->guardSlot = callee.lane;
				block.requiredSlots = std::max(block.requiredSlots, u32(callee.lane) + 1u);
			}
		}
		if (block.entry == NativeIrBlock::ParentSnapshot) block.entryTop = specializations.parentSnapshot->top;
		else if (block.entry == NativeIrBlock::Local) {
			// A trace follows one recorded arm. At LOOP the pre-roll already
			// applied the same writes/placements as a successful backedge.
			const auto& pred = m_blocks[i - 1];
			for (size_t edge = 0; edge < pred.successors.size(); ++edge) if (pred.successors[edge] == i) {
				block.entryTop = completedEdge(pred, edge).top;
				break;
			}
		}
		finalizeBlockExits(block, specializations.imageConstants, recorded);
		if (!m_newReferences.empty()) NativeReferenceValues::eliminateStores(block);
		if (const auto* enter = std::get_if<NativeInlineEnter>(&block.instructions.back().operation)) {
			block.terminal.frame = enter->child;
			// The callee frame starts with Top = its formal count, the same word
			// FrameEntryControl writes on an interpreted entry (ArgumentPlacement::top).
			block.terminal.top = NativeFrameTop::placed(enter->copied + enter->padded);
		} else if (const auto* ret = std::get_if<NativeInlineReturn>(&block.instructions.back().operation)) {
			block.terminal.frame = specializations.inlineFrames[block.frame - 1].parent;
			// Only a return into an open request is a MULTRES producer (the
			// caller's next instruction is an open consumer). A fixed request
			// leaves MULTRES dead in the caller, so no edge store is emitted:
			// {} keeps whatever registerTop holds. Do not "restore" the caller's
			// pre-call value here; nothing can read it (NativeFrameTop).
			const int callerBase = block.terminal.frame ? specializations.inlineFrames[block.terminal.frame - 1].base : 0;
			block.terminal.top = ret->takesAll ? NativeFrameTop::placed(ret->result - callerBase + ret->received) : NativeFrameTop{};
		}
		planNativeHistoryWrites(block);
		// An independent entry reconstructs an incoming field from its table.
		// Forwarding removed the original slot read, not this window requirement.
		for (unsigned fields = block.fieldParams.valuesIn | block.fieldParams.nodesIn; fields; fields &= fields - 1) {
			const auto receiver = block.fieldParams.fields[std::countr_zero(fields)].receiver;
			if (!receiver.loop) block.requiredSlots = std::max(block.requiredSlots, u32{receiver.index} + 1u);
		}
		for (const auto& type : block.entryTypes)
			block.requiredSlots = std::max(block.requiredSlots, u32{type.slot} + 1u);
		for (const auto& instruction : block.instructions) {
			block.requiredSlots = std::max(block.requiredSlots,
				std::visit(NativeWindowExtent{instruction.slots, cpuOwned}, instruction.operation));
			if (const auto* access = std::get_if<NativeUpvalueAccess>(&instruction.operation))
				block.requiredCaptures = std::max(block.requiredCaptures, static_cast<u16>(access->capture + 1u));
			if (const auto* move = std::get_if<NativeMove>(&instruction.operation); move && move->capture)
				block.requiredCaptures = std::max(block.requiredCaptures, static_cast<u16>(move->capture->index + 1u));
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
	if (recorded && indexed && (peeled || indexed > 1)) m_arrays.plan(m_blocks, m_instructions, indexed * (peeled ? 2 : 1));
	if (induction) {
		const bool extraReads = indexed && planArrayRanges(specializations, indexed, *induction);
		if (extraReads || std::get<NativeForLoop>(m_blocks.back().instructions.back().operation).recorded.initializers)
			uses.analyze(m_blocks, m_flow);
	}
	if (!specializations.hashSlots.empty()) m_hashes.plan(m_blocks, specializations.hashSlots.size() * (peeled ? 2 : 1));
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
	if (recorded) planTraceProgress(specializations);
	planAdmissionReplays(specializations);
}

} // namespace bmsx
