#include "machine/cpu/jit/ir/region.h"

#include <algorithm>
#include "machine/cpu/jit/source_policy.h"
#include "spec/blua32/cop0.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {
namespace {

struct NativeExitPlan {
	NativeBlockExit kind = NativeBlockExit::Continue;
	NativeExitOperands operands{};
};

// Checked operations leave the completed prefix plus the instruction's base
// charge to the runtime. Describe the operands here, not in the SLJIT code.
struct NativeCheckedExit {
	const NativeIrBlock& block;
	size_t row;
	std::span<const NativeImageConstant> constants;

	NativeExitPlan operator()(const auto&) const { return {}; }

	NativeExitPlan operator()(const NativeJump& op) const {
		return op.close ? NativeExitPlan{NativeBlockExit::CloseJump, {.scope = {u16(op.close - 1)}}} : NativeExitPlan{};
	}
	NativeExitPlan operator()(const NativeClosingSlot& op) const { return {NativeBlockExit::RegisterClosingSlot, {.scope = {op.slot}}}; }
	NativeExitPlan operator()(const NativeForControl& op) const {
		return op.prepare ? NativeExitPlan{NativeBlockExit::PrepareFor, {.numericFor = {op.target, op.base}}} : NativeExitPlan{};
	}
	NativeExitPlan operator()(const NativeInlineEnter& op) const { return {NativeBlockExit::Call, {.call = op.call}}; }
	NativeExitPlan operator()(const NativeInlineReturn& op) const {
		return {NativeBlockExit::Return, {.returned = {op.first, static_cast<i16>(op.open ? -1 : op.produced)}}};
	}
	NativeExitPlan operator()(const NativeMove& move) const {
		return move.conversion != ValueMoveKind::Copy && move.conversionCheck == NativeTagCheck::Dynamic
			? NativeExitPlan{NativeBlockExit::InvalidOperand} : NativeExitPlan{};
	}

	NativeExitPlan operator()(const NativeArithmetic& op) const {
		switch (std::get<NativeNumericPlan>(op.strategy).action) {
		case NativeNumericAction::Fault: BMSX_UNREACHABLE();
		case NativeNumericAction::Power: {
			const auto& plan = std::get<NativeNumericPlan>(op.strategy);
			return plan.left && plan.right ? NativeExitPlan{} : NativeExitPlan{NativeBlockExit::InvalidOperand};
		}
		case NativeNumericAction::Kernel: case NativeNumericAction::DynamicNumber:
		case NativeNumericAction::IntegerDivMod: case NativeNumericAction::DynamicWord: return {NativeBlockExit::InvalidOperand};
		case NativeNumericAction::Word: case NativeNumericAction::Float: return {};
		}
		BMSX_UNREACHABLE();
	}
	NativeExitPlan operator()(const NativePoolRead&) const { return {NativeBlockExit::InvalidConstant}; }
	NativeExitPlan operator()(const NativeTableAllocation& table) const { return {NativeBlockExit::AllocateTable, {.allocation = table}}; }
	NativeExitPlan operator()(const NativeLength& length) const { return {NativeBlockExit::Length, {.length = {length.result, length.source}}}; }

	NativeExitPlan operator()(const NativeVararg& placement) const {
		return placement.requested == 0 ? NativeExitPlan{} : NativeExitPlan{NativeBlockExit::Vararg, {.vararg = placement}};
	}

	NativeExitPlan operator()(const NativeControlAccess& access) const {
		switch (access.mode) {
		case NativeControlMode::ReadFault:
			return {NativeBlockExit::ControlFault};
		case NativeControlMode::ReadWord: case NativeControlMode::ReadZero:
			return access.checkPrivilege ? NativeExitPlan{NativeBlockExit::ControlFault} : NativeExitPlan{};
		case NativeControlMode::WriteWord: case NativeControlMode::ConsumeWord:
			if (!access.checkPrivilege && access.operand == NativeWordSource::Integer) return {};
			[[fallthrough]];
		case NativeControlMode::WriteSemantic:
			return {NativeBlockExit::WriteControl, {.control = {access.slot, access.field}}};
		}
		BMSX_UNREACHABLE();
	}

	NativeExitPlan operator()(const NativeUpvalueAccess& access) const {
		if (access.loopHome || access.closedCell) return {};
		return {access.access == NativeAccess::Read ? NativeBlockExit::ReadUpvalue : NativeBlockExit::WriteUpvalue,
			{.upvalue = {access.slot, access.capture}}};
	}

	NativeExitPlan operator()(const NativeIndexOperands& a) const {
		NativeExitOperands operands{.table = {.value = a.value, .receiver = a.receiver, .key = a.key}};
		switch (a.keyKind) {
		case NativeTableKey::Field: return {a.write ? NativeBlockExit::WriteField : NativeBlockExit::ReadField, operands};
		case NativeTableKey::Value: return {a.write ? NativeBlockExit::WriteIndex : NativeBlockExit::ReadIndex, operands};
		case NativeTableKey::Integer: return {a.write ? NativeBlockExit::WriteInteger : NativeBlockExit::ReadInteger, operands};
		}
		BMSX_UNREACHABLE();
	}
	NativeExitPlan operator()(const NativeMissingIndex& a) const { return (*this)(static_cast<const NativeIndexOperands&>(a)); }
	NativeExitPlan operator()(const NativeReferencedSlot& a) const {
		if (!block.instructions[row].newRef) return {};
		return (*this)(static_cast<const NativeIndexOperands&>(a));
	}
	NativeExitPlan operator()(const NativeTableAccess& access) const {
		const bool write = access.mode == NativeTableMode::Write;
		// Once the exact node is admitted, only a new key-selector check,
		// a result-tag guard, or deleting a field can leave the trace.
		if (access.keyKind == NativeTableKey::Field && (write ? access.store.nilValue == NativeNilValue::Present : !access.resultTag)) {
			const auto ref = block.nodeOperand(access, row);
			if (access.loopField || (ref && ref->input && nativeImageConstant(constants, access.key))) return {};
		}
		const NativeExitOperands operands{.table = {
			.value = access.value, .receiver = access.receiver, .key = access.key,
			.resultProof = access.keyKind == NativeTableKey::Field ? access.resultTag : std::nullopt,
		}};
		switch (access.keyKind) {
		case NativeTableKey::Field: return {write ? NativeBlockExit::WriteField : NativeBlockExit::ReadField, operands};
		case NativeTableKey::Value: return {write ? NativeBlockExit::WriteIndex : NativeBlockExit::ReadIndex, operands};
		case NativeTableKey::Integer: return {write ? NativeBlockExit::WriteInteger : NativeBlockExit::ReadInteger, operands};
		}
		BMSX_UNREACHABLE();
	}

	NativeExitPlan operator()(const NativeMemoryAccess& access) const {
		const NativeExitOperands operands{.memory = {access.displacement, access.slot, access.address, access.format, access.wordCount}};
		switch (access.mode) {
		case NativeMemoryMode::Load: return {NativeBlockExit::ReadMemory, operands};
		case NativeMemoryMode::Store: return {NativeBlockExit::WriteMemory, operands};
		case NativeMemoryMode::StoreWords: return {NativeBlockExit::WriteWords, operands};
		}
		BMSX_UNREACHABLE();
	}
};

struct NativeTerminalExit {
	NativeExitPlan operator()(const NativeMachineTrap& op) const { return {op.kind}; }
	NativeExitPlan operator()(const auto&) const { return {}; }
	NativeExitPlan operator()(const NativeHalt&) const { return {NativeHalt::terminalExit}; }
	NativeExitPlan operator()(const NativeExceptionReturn&) const { return {NativeExceptionReturn::terminalExit}; }
	NativeExitPlan operator()(const NativeCallSite& call) const { return {call.terminalExit, {.call = call}}; }
	NativeExitPlan operator()(const NativeTableIterator& iterator) const {
		return iterator.ownsSkip() ? NativeExitPlan{NativeBlockExit::Continue, {}} :
			NativeExitPlan{iterator.terminalExit, {.iterator = iterator}};
	}
	NativeExitPlan operator()(const NativeReturnSite& ret) const { return {ret.terminalExit, {.returned = ret}}; }
	NativeExitPlan operator()(const NativeConcat& concat) const { return {concat.terminalExit, {.concat = concat}}; }
	NativeExitPlan operator()(const NativeSetList& list) const { return {list.terminalExit, {.setList = list}}; }
	NativeExitPlan operator()(const NativeConcatRange& concat) const { return {concat.terminalExit, {.concatRange = concat}}; }
	NativeExitPlan operator()(const NativeClosure& closure) const { return {closure.terminalExit, {.closure = closure}}; }

	NativeExitPlan operator()(const NativeControlAccess& access) const {
		if (access.mode == NativeControlMode::WriteSemantic && access.field == COP0_EXEC)
			return {NativeBlockExit::WriteControl, {.control = {access.slot, access.field}}};
		if (access.mode == NativeControlMode::WriteWord && access.field == COP0_STATUS)
			return {NativeBlockExit::ControlBoundary};
		return {};
	}
};

// The observable prefix before a guest instruction. The charge and top
// describe only the instructions that already completed.
struct NativeResumePoint {
	struct CompletedInstruction {
		u32 pc, lastWord;
	};
	u32 pc;
	int cycles;
	NativeFrameTop top;
	std::optional<CompletedInstruction> completed{};
};

NativeIrExit scalarReplay(const NativeResumePoint& before, std::optional<NativeArithmeticFeedback> arithmetic = {}) {
	NativeIrExit exit{
		.exit = NativeBlockExit::ScalarBoundary,
		.operands = {.replay = {before.completed.has_value(), arithmetic}},
		.cycles = before.cycles, .top = before.top, .nextPc = before.pc,
	};
	if (before.completed) {
		exit.currentPc = before.completed->pc;
		exit.lastPc = before.completed->lastWord;
	}
	return exit;
}

} // namespace

void NativeIrRegion::buildBlock(std::span<NativeInstruction> operations, bool cpuOwned, u16 frame, const NativeBlockSource* tail) {
	const auto* skipped = tail ? tail->skippedInstruction : nullptr;
	auto& block = m_blocks.emplace_back(NativeIrBlock{
		.instructions = operations, .firstPc = operations.front().pc, .frame = frame});
	bool controlGuarded = false;
	const NativeMove* provedCapture = nullptr;
	for (auto& instruction : operations) {
		block.sourceWords += instruction.width;
		// One activation and one straight-line path. Arithmetic and register
		// writes do not rebind an open local; a new block proves its own binding.
		if (auto* move = std::get_if<NativeMove>(&instruction.operation); move && move->capture) {
			move->capture->guard = !provedCapture || provedCapture->capture->index != move->capture->index
				|| provedCapture->captureSlot() != move->captureSlot();
			provedCapture = move;
		} else if (provedCapture && nativeHeapEffect(instruction) == NativeHeapEffect::Boundary) provedCapture = nullptr;
		if (auto* control = std::get_if<NativeControlAccess>(&instruction.operation)) {
			control->checkPrivilege = !controlGuarded;
			controlGuarded = true;
		}
	}
	const auto& last = operations.back();
	const auto& final = last.operation;
	const bool reachesEnd = nativeOperationFlow(final) != NativeOperationFlow::LeavesNative;
	const auto* call = std::get_if<NativeCallSite>(&final);
	// A non-inlined call in a virtual activation first publishes that
	// activation. The shared CALL gate then has the correct live frame.
	block.inlineBuiltin = !block.frame && reachesEnd && cpuOwned && call
		&& static_cast<unsigned>(call->supplied) <= 2u && call->requested <= 1;
	if (std::holds_alternative<NativeComparison>(final) && skipped) {
		block.skippedWidth = skipped->width;
		block.sourceWords += skipped->width;
		block.hasFusedJump = tail->jump != NativePairedJump::ResumeAtJump && nativeComparisonPairsJump(*skipped);
		block.issuedJump = tail->jump == NativePairedJump::Issued;
		if (block.hasFusedJump) block.fusedJumpCycles = skipped->baseCycles;
	} else if (auto* iterator = std::get_if<NativeTableIterator>(&operations.back().operation); iterator && skipped) {
		block.skippedWidth = iterator->skipWidth = skipped->width;
		block.sourceWords += skipped->width;
	}
	const auto [kind, operands] = std::visit(NativeTerminalExit{}, final);
	const auto* jump = std::get_if<NativeJump>(&final);
	block.terminal = {.exit = kind, .operands = operands,
		.nextPc = jump ? jump->target : block.hasFusedJump ? skipped->bx() : last.pc + u32{last.width} * INSTRUCTION_BYTES};
	block.nativeSuccessor = reachesEnd && kind == NativeBlockExit::Continue;
	if (tail && block.nativeSuccessor) block.deadAfter = tail->deadAfter;
}

void NativeIrRegion::finalizeBlockExits(NativeIrBlock& block, int base, std::span<const NativeImageConstant> constants, bool recorded) {
	if (block.terminal.exit == NativeBlockExit::InvalidOperand) truncateOwnFieldAddresses(block);
	block.firstSideExit = static_cast<u16>(m_sideExits.size());
	const auto appendExit = [&](const NativeIrExit& exit, NativeIrSideExit& id) -> NativeIrExit& {
		if (m_sideExits.capacity() == 0) m_sideExits.reserve(m_instructions.size());
		id = block.sideExitCount++;
		return m_sideExits.emplace_back(exit);
	};
	// Timing is independent of the selected fast path. Materialize an exit
	// only for a path the specialized operation can take.
	NativeIrExit state{.top = block.entryTop};
	for (size_t row = 0; row < block.instructions.size(); ++row) {
		auto& instruction = block.instructions[row];
		const u32 pc = instruction.pc;
		NativeResumePoint before{pc, state.cycles, state.top};
		if (pc != block.firstPc) {
			before.completed = NativeResumePoint::CompletedInstruction{state.currentPc, state.lastPc};
		}
		state.cycles += instruction.baseCycles;
		state.currentPc = pc;
		state.nextPc = pc + u32{instruction.width} * INSTRUCTION_BYTES;
		state.lastPc = state.nextPc - INSTRUCTION_BYTES;
		const auto* memory = std::get_if<NativeMemoryAccess>(&instruction.operation);
		if (memory && memory->format == MemoryAccessKind::F64LE)
			state.cycles += F64_ACCESS_EXTRA_CYCLES;
		const auto* table = std::get_if<NativeTableAccess>(&instruction.operation);
		if (table && table->mode == NativeTableMode::ReadMethod)
			state.top = state.top.written(instruction.slots.writes.end() - base);
		const auto [slow, operands] = std::visit(NativeCheckedExit{block, row, constants}, instruction.operation);
		if (slow == NativeBlockExit::ReadField && recorded && (table->hash.count || table->prototype)) {
			// HREFK/HLOAD guards have not performed a Lua lookup. Resume at
			// the access, so a hot alternative records its own slot or __index.
			appendExit(scalarReplay(before), instruction.replay).hot = true;
			instruction.slow = instruction.replay;
		} else if (slow != NativeBlockExit::Continue) {
			auto& exit = appendExit(state, instruction.slow);
			exit.exit = slow;
			exit.operands = operands;
			if (const auto* jump = std::get_if<NativeJump>(&instruction.operation)) exit.nextPc = jump->target;
			if (const auto* allocation = std::get_if<NativeTableAllocation>(&instruction.operation); allocation && allocation->record) {
				const auto& plan = *allocation->record;
				// The cold allocator issues only NEWT. Its ordinary successor
				// owns the field stores, whether allocation succeeds or parks.
				exit.cycles -= plan.count * BASE_CYCLES[u8(OpCode::SETFIELD)];
				exit.nextPc = pc + allocation->issueWords * INSTRUCTION_BYTES;
				exit.lastPc = exit.nextPc - INSTRUCTION_BYTES;
				state.currentPc = plan.lastInstructionPc;
			}
		}
		auto* arithmetic = std::get_if<NativeArithmetic>(&instruction.operation);
		auto* numeric = arithmetic ? &std::get<NativeNumericPlan>(arithmetic->strategy) : nullptr;
		const auto* move = std::get_if<NativeMove>(&instruction.operation);
		if (numeric) {
			auto& plan = *numeric;
			if (plan.guardLeft || plan.guardRight)
				appendExit(scalarReplay(before, std::exchange(plan.feedbackAssumption, {})), instruction.replay);
		} else if (move && move->capture && move->capture->guard) {
			appendExit(scalarReplay(before), instruction.replay);
		} else if (const auto* loop = std::get_if<NativeForLoop>(&instruction.operation); loop && (!loop->proved || loop->lap != NativeForLoop::Steady)) {
			appendExit(scalarReplay(before), instruction.replay);
		} else if (const auto* cmp = std::get_if<NativeComparison>(&instruction.operation)) {
			const auto* strategy = std::get_if<NativeComparisonStrategy>(&cmp->strategy);
			if (const auto* slice = std::get_if<NativeStringSliceEquality>(&cmp->strategy)) {
				// Both snapshots resume before CALL. An alternative callee, range
				// or backing can become a side trace; funding/IRQ is not a type.
				appendExit(scalarReplay(before), instruction.replay);
				appendExit(scalarReplay(before), instruction.slow).hot = true;
				state.currentPc = state.nextPc - u32(slice->compareWords) * INSTRUCTION_BYTES;
				state.top = NativeFrameTop::placed(slice->top);
			} else if (strategy && (*strategy == NativeComparisonStrategy::Kernel || (cmp->operation != OpCode::EQ
				&& (*strategy == NativeComparisonStrategy::LeftInteger || *strategy == NativeComparisonStrategy::RightInteger))))
				appendExit(scalarReplay(before), instruction.replay);
		} else if (const auto* enter = std::get_if<NativeInlineEnter>(&instruction.operation); enter && enter->guardSlot >= NativeInlineEnter::AtCall) {
			appendExit(scalarReplay(enter->guardSlot < 0 ? before : NativeResumePoint{block.firstPc, 0, block.entryTop}), instruction.replay);
		} else if (std::holds_alternative<NativeReplay>(instruction.operation)) {
			appendExit(scalarReplay(before), instruction.replay);
		}
		// A completed memory transfer pays for its words. Register writes have no slot tariff.
		if (memory) state.cycles += memory->wordCount;
		if (const auto* vararg = std::get_if<NativeVararg>(&instruction.operation); vararg && vararg->requested < 0)
			state.top = {}; // The datapath supplies the exact dynamic top.
		const auto& writes = instruction.slots.writes;
		// A terminal semantic operation owns its result placement.
		const bool placesResults = &instruction != &block.instructions.back() || block.terminal.exit == NativeBlockExit::Continue;
		if (placesResults && !(move && move->capture && move->capture->store)
			&& !std::holds_alternative<NativeInlineReturn>(instruction.operation) && writes.count != 0 && !writes.open
			&& !std::holds_alternative<NativeTableIterator>(instruction.operation) && !std::holds_alternative<NativeIsNext>(instruction.operation))
			state.top = state.top.written(writes.end() - base);
	}

	const auto& final = block.instructions.back().operation;
	if (block.inlineBuiltin) {
		const auto& call = std::get<NativeCallSite>(final);
		if (call.calleeCheck != NativeTagCheck::Rejected) {
			auto& completed = appendExit(state, block.completedCall);
			completed.exit = NativeBlockExit::CompletedCall;
			completed.cycles = 0;
			completed.top = call.requested < 0 ? NativeFrameTop{} : NativeFrameTop::placed(call.callee - base + call.requested);
		} else {
			block.successors[0] = m_blocks.size();
		}
	}
	if (std::holds_alternative<NativeComparison>(final)) {
		if (block.hasFusedJump) {
			// A compare can exhaust its grant, including a string surcharge.
			appendExit(state, block.beforeFusedJump);
		}
		auto& taken = appendExit(state, block.taken);
		taken.exit = block.skippedWidth == 0 ? NativeBlockExit::SkipInstruction : NativeBlockExit::Continue;
		taken.nextPc += u32{block.skippedWidth} * INSTRUCTION_BYTES;
		if (block.hasFusedJump) {
			state.cycles += block.fusedJumpCycles;
			state.currentPc = state.nextPc;
			state.lastPc = taken.nextPc - INSTRUCTION_BYTES;
		}
	} else if (const auto* entry = std::get_if<NativeIsNext>(&final)) {
		appendExit(state, block.taken).nextPc = entry->target;
	} else if (const auto* control = std::get_if<NativeForControl>(&final)) {
		appendExit(state, block.taken).nextPc = control->target;
	} else if (const auto* loop = std::get_if<NativeForLoop>(&final)) {
		appendExit(state, block.taken).nextPc = loop->target;
	} else if (const auto* branch = std::get_if<NativeTruthBranch>(&final)) {
		appendExit(state, block.taken).nextPc = branch->target;
	} else if (const auto* iterator = std::get_if<NativeTableIterator>(&final); iterator && iterator->ownsSkip()) {
		// A guard miss executes the untouched generic iterator path at the
		// following PC. A matching cursor places all results, even at end.
		auto& taken = appendExit(state, block.taken);
		taken.top = taken.top.written(iterator->first + iterator->count - base);
		taken.nextPc += u32{iterator->skipWidth} * INSTRUCTION_BYTES;
	}
	for (auto& site : std::span(m_sideExits).subspan(block.firstSideExit, block.sideExitCount)) site.frame = block.frame;
	block.terminal.frame = block.frame;
	block.terminal.cycles = state.cycles;
	block.terminal.top = state.top;
	block.terminal.currentPc = state.currentPc;
	block.terminal.lastPc = state.lastPc;
}

const NativeIrExit& NativeIrRegion::completedEdge(const NativeIrBlock& block, size_t edge) const {
	if (edge) return sideExits(block)[*block.taken];
	return block.completedCall ? sideExits(block)[*block.completedCall] : block.terminal;
}

void NativeIrRegion::planAdmissionReplays(NativeCompileSpecializations specs) {
	const auto* parent = specs.parentSnapshot;
	static_assert(4u * NATIVE_IR_MAX_INSTRUCTIONS <= std::numeric_limits<NativeIrReplayId>::max());
	m_admissionReplays.reserve(m_blocks.size());
	const auto appendReplay = [&](const NativeResumePoint& point) {
		const auto id = static_cast<NativeIrReplayId>(m_admissionReplays.size());
		m_admissionReplays.push_back(scalarReplay(point));
		return id;
	};
	for (auto& block : m_blocks) {
		if (block.entry != NativeIrBlock::Local) {
			NativeResumePoint entry{block.firstPc, 0, block.entryTop};
			if (block.entry == NativeIrBlock::ParentSnapshot && parent->hasCompletedInstruction)
				entry.completed = NativeResumePoint::CompletedInstruction{parent->currentPc, parent->lastPc};
			if (specs.rootClosure.address && !(parent && parent->rootClosure.address)) {
				block.closureReplay = appendReplay(entry);
				m_admissionReplays.back().frame = block.frame;
			}
			block.entryReplay = appendReplay(entry);
			m_admissionReplays.back().frame = block.frame;
		}
		const auto& primary = completedEdge(block, 0);
		for (size_t edge = 0; edge < block.successors.size(); ++edge) {
			const auto target = block.successors[edge];
			if (target == m_blocks.size()) continue;
			const auto& successor = m_blocks[target];
			if ((successor.loop.captures.empty() || successor.loop.id == block.loop.id)
				&& (successor.entryTypes.empty() || block.provesEntryTo(target))
				&& !block.fieldParams.edgeTagGuards[edge])
				continue;
			const auto& completed = completedEdge(block, edge);
			const auto charge = block.groupEdge == edge ? successor.grantPrefix : 0;
			if (edge == 1 && block.edgeReplay[0] && target == block.successors[0]
				&& !block.groupEdge && completed.top.operand == primary.top.operand
				&& completed.currentPc == primary.currentPc && completed.lastPc == primary.lastPc) {
				block.edgeReplay[edge] = block.edgeReplay[0];
				continue;
			}
			block.edgeReplay[edge] = appendReplay({successor.firstPc, charge, completed.top,
				NativeResumePoint::CompletedInstruction{completed.currentPc, completed.lastPc}});
			m_admissionReplays.back().frame = successor.frame;
		}
	}
}

} // namespace bmsx
