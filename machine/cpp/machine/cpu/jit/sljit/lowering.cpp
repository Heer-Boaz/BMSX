#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/thread.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/upvalue.h"
#include "machine/common/numeric.h"

#include <bit>

#include <algorithm>
#include <new>
#include "spec/blua32/instruction_format.h"

namespace bmsx {

NativeLowering::NativeLowering(Workspace& workspace, std::span<const std::unique_ptr<NativeBlock>> blocks,
	const NativeCodeBindings& bindings, const NativeIrRegion& ir, std::span<const NativeRecordTemplate> records,
	std::span<NativeBlockExitSite> replays, NativeRegisterUses& uses, const NativeCompileSpecializations& specs, const NativeRegisterCache::State* parentState)
	: m_compiler(sljit_create_compiler(nullptr)), m_cache(workspace.recipes, m_compiler, NativeBlockAbi::words, NativeBlockAbi::tags,
													  NativeBlockAbi::wordRegisters, NativeBlockAbi::floatRegisters),
	  m_workspace(workspace), m_blocks(blocks), m_bindings(bindings), m_ir(ir.blocks()), m_newReferences(ir.newReferences()), m_recordPlans(ir.recordPlans()), m_templates(records), m_admissionReplays(replays), m_uses(uses),
	  m_constants(specs.imageConstants), m_prototypes(specs.prototypeProbes), m_indexKey(specs.indexKey), m_newIndexKey(specs.newIndexKey), m_rootClosure(specs.rootClosure), m_parentSnapshot(specs.parentSnapshot), m_parentState(parentState) {
	if (!m_compiler)
		throw std::bad_alloc();
	sljit_set_context(m_compiler, 0, NativeBlockAbi::signature, NativeBlockAbi::scratches, NativeBlockAbi::saveds,
		NativeBlockAbi::stackBytes);
	planEntries(ir.instructions());
}

void NativeLowering::Workspace::prepare(std::span<const std::unique_ptr<NativeBlock>> blocks) {
	entries.assign(blocks.size(), {});
	branches.reserve(blocks.size() * 2);
	external.reserve(blocks.size() * 2);
	size_t exits = 0;
	for (const auto& block : blocks)
		exits += block->sideExits.size();
	coldExits.reserve(exits + blocks.size() * 2);
	coldBranches.reserve(exits * 2 + blocks.size());
}

void NativeLowering::Workspace::clear() {
	recipes.clear();
	entries.clear();
	entryOverwrites.clear();
	branches.clear();
	external.clear();
	coldExits.clear();
	snapshotWords.clear();
	snapshotCalls.clear();
	coldBranches.clear();
#if defined(BMSX_NATIVE_DECISION_MAP)
	notes.clear();
	spans.clear();
#endif
	for (auto& transfers : coldTransfers) transfers.clear();
	numericWordMisses.clear();
	romReads.clear();
	localIoWrites.clear();
	storeBarriers.clear();
}

NativeLowering::~NativeLowering() {
	m_workspace.clear();
	sljit_free_compiler(m_compiler);
}
NativeRegisterCache::Operand NativeLowering::readTyped(
	int selector, ValueTag tag, sljit_s32 wordScratch, sljit_s32 floatScratch) {
	if (selector >= 0)
		return m_cache.read(selector, tag);
	emitPoolWord(-selector - 1, wordScratch);
	if (tag != ValueTag::Float)
		return {wordScratch, tag, -1};
	sljit_emit_fcopy(m_compiler, SLJIT_COPY32_TO_F32, floatScratch, wordScratch);
	return {floatScratch, tag, -1};
}

std::pair<sljit_s32, sljit_sw> NativeLowering::readIntegerOperand(int selector, sljit_s32 scratch) {
	if (selector < 0) {
		if (const auto word = nativeImageConstant(m_constants, -selector - 1))
			return {SLJIT_IMM, toSignedWord(valuePayload(*word))};
	}
	return {readTyped(selector, ValueTag::Integer, scratch).reg, 0};
}

void NativeLowering::emitPoolWord(u32 index, sljit_s32 word) {
	auto* c = m_compiler;
	if (const auto constant = nativeImageConstant(m_constants, index)) {
		sljit_emit_op1(c, SLJIT_MOV32, word, 0, SLJIT_IMM, valuePayload(*constant));
		return;
	}
	constexpr auto base = offsetof(NativeBlockRunState, constants);
	NativeBlockAbi::loadState(c, word);
	sljit_jump* loaded = nullptr;
	if constexpr (std::endian::native == std::endian::big) {
		auto* hostPool = sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_MEM1(word),
			base + ConstValueSpan::ramOffset(), SLJIT_IMM, 0);
		sljit_emit_op1(c, SLJIT_MOV_P, word, 0, SLJIT_MEM1(word), base + ConstValueSpan::wordsOffset());
		sljit_emit_op1(c, SLJIT_REV32, word, 0, SLJIT_MEM1(word), index * sizeof(u32));
		loaded = sljit_emit_jump(c, SLJIT_JUMP);
		sljit_set_label(hostPool, sljit_emit_label(c));
	}
	sljit_emit_op1(c, SLJIT_MOV_P, word, 0, SLJIT_MEM1(word), base + ConstValueSpan::wordsOffset());
	sljit_emit_op1(c, SLJIT_MOV32, word, 0, SLJIT_MEM1(word), index * sizeof(u32));
	if constexpr (std::endian::native == std::endian::big)
		sljit_set_label(loaded, sljit_emit_label(c));
}

void NativeLowering::emitPoolTag(u32 index, sljit_s32 tag) {
	auto* c = m_compiler;
	if (const auto constant = nativeImageConstant(m_constants, index)) {
		sljit_emit_op1(c, SLJIT_MOV32, tag, 0, SLJIT_IMM, static_cast<u8>(valueTag(*constant)));
		return;
	}
	NativeBlockAbi::loadState(c, tag);
	sljit_emit_op1(c, SLJIT_MOV_P, tag, 0, SLJIT_MEM1(tag),
		offsetof(NativeBlockRunState, constants) + ConstValueSpan::tagsOffset());
	sljit_emit_op1(c, SLJIT_MOV_U8, tag, 0, SLJIT_MEM1(tag), index);
}

sljit_jump* NativeLowering::guardTag(int selector, ValueTag tag, sljit_s32 scratch) {
	if (selector >= 0) return m_cache.guard(selector, tag, scratch);
	emitPoolTag(-selector - 1, scratch);
	return sljit_emit_cmp(m_compiler, SLJIT_NOT_EQUAL | SLJIT_32, scratch, 0, SLJIT_IMM, static_cast<u8>(tag));
}

void NativeLowering::lowerOperation(const NativeConstantLoad& load, const NativeInstruction&) {
	if (const auto constant = nativeImageConstant(m_constants, load.index)) {
		emitConstant(load.result, *constant);
		return;
	}
	emitPoolWord(load.index, SLJIT_R0);
	emitPoolTag(load.index, SLJIT_R1);
	emitRawStore(load.result, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, load.result));
}

void NativeLowering::emitPayload(int selector, sljit_s32 word) {
	if (selector >= 0)
		m_cache.emitWord(selector, word);
	else
		emitPoolWord(-selector - 1, word);
}

void NativeLowering::emitTag(int selector, sljit_s32 tag) {
	if (selector >= 0)
		m_cache.emitTag(selector, tag);
	else
		emitPoolTag(-selector - 1, tag);
}

void NativeLowering::emitRawLoad(int selector, sljit_s32 word, sljit_s32 tag) {
	emitPayload(selector, word);
	emitTag(selector, tag);
}

void NativeLowering::emitRawStore(int guest, sljit_s32 word, sljit_s32 tag, NativeOperandDemand demand) {
	const auto dest = m_cache.writeRaw(guest, demand);
	sljit_emit_op1(m_compiler, SLJIT_MOV32, dest.word, dest.wordOffset, word, 0);
	sljit_emit_op1(m_compiler, SLJIT_MOV_U8, dest.tag, dest.tagOffset, tag, 0);
}
void NativeLowering::emitConstant(int guest, Value value) {
	const auto tag = valueTag(value);
	if (tag <= ValueTag::True) m_cache.definePrimitives(guest, 1, tag);
	else m_cache.defineValue(guest, {NativeRecoverySource::Immediate, valuePayload(value)}, {NativeRecoverySource::Immediate, u8(tag)});
}
void NativeLowering::fault(Guard guard, NativeBlockExitSite& site, const State& state, Charge charge BMSX_TRACE_ONLY(, NativeStopReason check)) {
#if defined(BMSX_NATIVE_DECISION_MAP)
	auto* jump = guard.jump;
	if (!jump) m_workspace.notes.push_back({"not-emitted", nullptr, site.instructionPc(), site.exit, guard.origin, guard.reason});
#else
	auto* jump = guard;
#endif
	// Several guards of one guest operation can publish the same state.
	if (!jump) return;
	const SemanticExit target{&site, charge};
	// Guard-owned sides have one patch address and one inherited snapshot.
	// Do not split their machine ABI to get a diagnostic classification.
	BMSX_TRACE_ONLY(if (site.exit == NativeBlockExit::ScalarBoundary && site.link.guard) check = NativeStopReason::GuardReplay;)
	for (size_t i = m_workspace.coldExits.size(); i != 0;) {
		const auto& exit = m_workspace.coldExits[--i];
		if (exit.target != target) break;
		BMSX_TRACE_ONLY(if (exit.check != check) continue;)
		if (m_cache.samePublication(exit.state, state)) {
			m_workspace.coldBranches.push_back({jump, i
#if defined(BMSX_NATIVE_DECISION_MAP)
				, guard.origin, guard.reason
#endif
			});
			return;
		}
	}
	m_workspace.coldBranches.push_back({jump, m_workspace.coldExits.size()
#if defined(BMSX_NATIVE_DECISION_MAP)
		, guard.origin, guard.reason
#endif
	});
	m_workspace.coldExits.push_back({.target = target, .state = state BMSX_TRACE_ONLY(, .check = check)});
}
void NativeLowering::lowerOperation(const NativeForwardedLoad& read, const NativeInstruction&) {
	if (read.lastUse && m_cache.takeRetained(read.home, read.result, read.tag)) return;
	m_cache.useRetained(read.result, read.home, read.tag);
}

void NativeLowering::lowerOperation(const NativeMove& instruction, const NativeInstruction& row) {
	if (instruction.capture && instruction.capture->guard) {
		auto* c = m_compiler;
		auto& replay = *sideExit(row.replay);
		emitCaptureCell(replay.activation, instruction.capture->index, SLJIT_R1, SLJIT_R1);
		sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R1), UPVALUE_WORD_REF);
		if constexpr (std::endian::native == std::endian::big)
			sljit_emit_op1(c, SLJIT_REV32, SLJIT_R0, 0, SLJIT_R0, 0);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
		const auto offset = instruction.captureSlot() * sizeof(u32);
		if (offset) sljit_emit_op2(c, SLJIT_ADD, SLJIT_R1, 0, NativeBlockAbi::words, 0, SLJIT_IMM, offset);
		fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL, SLJIT_R0, 0, offset ? SLJIT_R1 : NativeBlockAbi::words, 0), replay, m_cache.state());
	}
	const auto mode = instruction.conversion;
	if (mode == ValueMoveKind::Copy) {
		if (instruction.source >= 0) {
			m_cache.copyValue(instruction.result, instruction.source, instruction.copyTag);
			return;
		}
		if (const auto constant = nativeImageConstant(m_constants, -instruction.source - 1)) {
			emitConstant(instruction.result, *constant);
			return;
		}
		if (!instruction.copyTag) {
			emitRawLoad(instruction.source, SLJIT_R0, SLJIT_R1);
			emitRawStore(instruction.result, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, instruction.result));
			return;
		}
		if (*instruction.copyTag <= ValueTag::True) {
			m_cache.definePrimitives(instruction.result, 1, *instruction.copyTag);
			return;
		}
		const auto source = readTyped(instruction.source, *instruction.copyTag);
		const auto target = m_cache.write(instruction.result, source.tag);
		if (source.reg != target.reg) {
			if (source.tag == ValueTag::Float)
				sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, target.reg, 0, source.reg, 0);
			else
				sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, source.reg, 0);
		}
		return;
	}
	const ValueTag required = mode == ValueMoveKind::FloatBits ? ValueTag::Float : ValueTag::Integer;
	if (instruction.conversionCheck == NativeTagCheck::Dynamic)
		fault(guardTag(instruction.source, required, SLJIT_R0), *sideExit(row.slow), m_cache.state());
	const auto source = readTyped(instruction.source, required);
	const auto target = m_cache.write(instruction.result, required == ValueTag::Float ? ValueTag::Integer : ValueTag::Float);
	sljit_emit_fcopy(m_compiler, required == ValueTag::Float ? SLJIT_COPY32_FROM_F32 : SLJIT_COPY32_TO_F32,
		required == ValueTag::Float ? source.reg : target.reg, required == ValueTag::Float ? target.reg : source.reg);
}
void NativeLowering::lowerOperation(const NativeNot& instruction, const NativeInstruction&) {
	if (instruction.sourceTruthy)
		emitConstant(instruction.result, valueBool(!*instruction.sourceTruthy));
	else {
		emitTag(instruction.source, SLJIT_R1);
		const auto [tag, offset] = m_cache.writePrimitiveTag(instruction.result, m_uses.nextOperandDemand(m_instruction, instruction.result));
		const auto result = SLJIT_IS_REG(tag) ? tag : SLJIT_R1;
		sljit_emit_op2u(m_compiler, SLJIT_SUB32 | SLJIT_SET_LESS, SLJIT_R1, 0, SLJIT_IMM, u8(ValueTag::True));
		sljit_emit_op1(m_compiler, SLJIT_MOV32, result, 0, SLJIT_IMM, u8(ValueTag::False));
		sljit_emit_select(m_compiler, SLJIT_LESS | SLJIT_32, result, SLJIT_IMM, u8(ValueTag::True), result);
		if (!SLJIT_IS_REG(tag)) sljit_emit_op1(m_compiler, SLJIT_MOV_U8, tag, offset, result, 0);
	}
}

void NativeLowering::lowerOperation(const NativeReplay&, const NativeInstruction& row) {
	fault(sljit_emit_jump(m_compiler, SLJIT_JUMP), *sideExit(row.replay), m_cache.state());
	m_terminal = true;
}

void NativeLowering::lowerOperation(const NativeClosingSlot& slot, const NativeInstruction& row) {
	emitTag(slot.slot, SLJIT_R1);
	fault(sljit_emit_cmp(m_compiler, SLJIT_GREATER | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, u8(ValueTag::False)),
		*sideExit(row.slow), m_cache.state());
}

void NativeLowering::lowerOperation(const NativeMachineTrap&, const NativeInstruction&) {
	emitExit(m_blocks[m_current]->terminal);
}

void NativeLowering::lowerOperation(const NativeJump& jump, const NativeInstruction& row) {
	if (jump.close) {
		auto& close = *sideExit(row.slow);
		if (!m_bindings.cpu) { emitExit(close); return; }
		auto* c = m_compiler;
		NativeBlockAbi::loadState(c, SLJIT_R2);
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), offsetof(NativeBlockRunState, frame));
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), offsetof(CallFrame, thread));
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), SLJIT_OFFSETOF(Thread, nativeRecord));
		constexpr auto loadCount = std::endian::native == std::endian::big ? SLJIT_REV32 : SLJIT_MOV32;
		sljit_emit_op1(c, loadCount, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R2), int(ThreadField::ProtectedDepth));
		sljit_emit_op2(c, SLJIT_AND32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, THREAD_CONTROL_COUNT_MASK);
		sljit_emit_op2(c, SLJIT_OR32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R2), int(ThreadField::OpenHead));
		fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0), close, m_cache.state());
	}
	emitExit(m_blocks[m_current]->terminal);
}

void NativeLowering::lowerOperation(const NativeLiteral& literal, const NativeInstruction&) {
	emitConstant(literal.result, literal.value);
}

void NativeLowering::lowerOperation(const NativeTruthBranch& branch, const NativeInstruction&) {
	const auto& block = m_ir[m_current];
	auto& terminal = m_blocks[m_current]->terminal;
	emitTag(branch.condition, SLJIT_R1);
	auto* falsey = sljit_emit_cmp(m_compiler, SLJIT_LESS_EQUAL | SLJIT_32, SLJIT_R1, 0,
		SLJIT_IMM, static_cast<u8>(ValueTag::False));
	const auto state = m_cache.state();
	emitExit(branch.takeOnTruthy ? *sideExit(block.taken) : terminal, branch.takeOnTruthy, EdgePosition::BeforeAlternate);
	sljit_set_label(falsey, sljit_emit_label(m_compiler));
	m_cache.setState(state);
	emitExit(branch.takeOnTruthy ? terminal : *sideExit(block.taken), !branch.takeOnTruthy);
}

void NativeLowering::lower(const NativeInstruction& source) {
#if defined(BMSX_NATIVE_DECISION_MAP)
	auto* begin = sljit_emit_label(m_compiler);
	if (std::holds_alternative<NativeForwardedLoad>(source.operation))
		m_workspace.notes.push_back({"forwarded", nullptr, source.pc, NativeBlockExit::Continue});
#endif
	++m_instruction;
	if (m_terminal)
		return;
	m_cache.beginInstruction([&](const auto& binding) -> NativeRegisterUses::Use {
		if (binding.bank == NativeRegisterCache::Bank::TableRef) return {m_uses.nextRefRead(m_instruction - 1, binding.slot)};
		if (binding.bank == NativeRegisterCache::Bank::HashBase) return {std::max(0, binding.nextUse - 1)};
		if (binding.bank == NativeRegisterCache::Bank::Guest) return m_uses.guestUse(m_instruction - 1, binding.slot);
		return {m_uses.nextRetainedRead(m_instruction - 1, static_cast<u8>(binding.slot))};
	});

	const auto row = m_ir[m_current].values.firstRow + m_instruction - 1;
	auto phis = std::span(m_phis).first(m_phiCount);
	while (m_nextPhi < phis.size() && phis[m_nextPhi].row < row) ++m_nextPhi;
	const auto first = m_nextPhi;
	while (m_nextPhi < phis.size() && phis[m_nextPhi].row == row) ++m_nextPhi;
	m_cache.applyConstraints(m_constraints[m_instruction - 1], phis.subspan(first, m_nextPhi - first));
	if (m_instruction == 1) {
		const auto& last = m_ir[m_current].instructions.back();
		if (const auto* enter = std::get_if<NativeInlineEnter>(&last.operation); enter && enter->guardSlot >= 0) {
			auto& replay = *sideExit(last.replay);
			emitCallSpecialization(*enter, enter->guardSlot, replay, replay);
		}
	}
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	// The translator selects the events; here only emit the actual counter.
	constexpr std::array<sljit_sw, 6> counters{
		-1, offsetof(DiagnosticNativeOpcodeCounts, newt), offsetof(DiagnosticNativeOpcodeCounts, call),
		offsetof(DiagnosticNativeOpcodeCounts, setfield), offsetof(DiagnosticNativeOpcodeCounts, concat),
		offsetof(DiagnosticNativeOpcodeCounts, concatn),
	};
	sljit_sw offset = counters[static_cast<size_t>(source.attempt)];
	if (offset >= 0) {
		offset += offsetof(NativeBlockRunState, diagnosticOpcodes);
		NativeBlockAbi::loadState(m_compiler, SLJIT_R0);
		sljit_emit_op2(m_compiler, SLJIT_ADD32, SLJIT_MEM1(SLJIT_R0), offset, SLJIT_MEM1(SLJIT_R0), offset, SLJIT_IMM, 1);
	}
#endif
	if (source.newRef) emitNewReference(m_newReferences[source.newRef - 1], source);
	std::visit([&](const auto& op) {
		lowerOperation(op, source);
	}, source.operation);
#if defined(BMSX_NATIVE_DECISION_MAP)
	m_workspace.spans.push_back({begin, sljit_emit_label(m_compiler), source.pc});
#endif
}

void NativeLowering::endBlock() {
	if (!m_terminal) {
		m_cache.reserveScratch(edgeWordUses(m_ir[m_current]));
		emitExit(m_blocks[m_current]->terminal);
	}
}
void* NativeLowering::generate(size_t& codeBytes, std::vector<u32>& snapshotMaps) {
	for (size_t i = 0; i < m_ir.size(); ++i) {
		beginBlock(i);
		for (const auto& instruction : m_ir[i].instructions) lower(instruction);
		endBlock();
	}
	// Adjacent native bodies share a fallthrough. Only external callers
	// execute the public admission and its register imports.
	for (size_t i = 0; i < m_blocks.size(); ++i) {
		const auto& entry = m_workspace.entries[i];
		if (entry.guarded || m_ir[i].entry != NativeIrBlock::Public) continue;
		emitPublicEntry(i);
		sljit_set_label(sljit_emit_jump(m_compiler, SLJIT_JUMP), entry.proven);
	}
	emitRomReads();
	emitNumericWordMisses();
	emitLocalIoWrites();
	emitStoreBarriers();
	// Guard branches select sparse snapshot data, not an emitted copy of
	// every store in that snapshot. No call or register save on a hit.
	auto& coldExits = m_workspace.coldExits;
	auto& maps = m_workspace.snapshotWords;
	for (size_t i = 0; i < coldExits.size(); ++i) {
		auto& exit = coldExits[i];
		if (m_cache.samePublication(exit.state, State{})) continue;
		if (i && coldExits[i - 1].map && m_cache.samePublication(coldExits[i - 1].state, exit.state)) {
			exit.map = coldExits[i - 1].map;
			continue;
		}
		const size_t first = maps.size();
		maps.push_back(0);
		m_cache.appendSnapshot(exit.state, maps);
		maps[first] = static_cast<u32>(maps.size() - first - 1);
		exit.map = first;
	}
	for (auto& exit : coldExits) if (exit.guard || (exit.target.site->exit == NativeBlockExit::ScalarBoundary && exit.target.site->link.guard)) {
		const auto at = maps.size();
		maps.push_back(0);
		m_cache.appendRegisterHints(exit.state, maps);
		if (maps.size() == at + 1) maps.pop_back();
		else { maps[at] = static_cast<u32>(maps.size() - at - 1); exit.hints = at; }
	}
	// Freeze the map array before embedding its addresses. It belongs to
	// the region, outside executable memory, not to the compiler or the VM.
	snapshotMaps.assign(maps.begin(), maps.end());
	for (auto& exit : coldExits) {
		exit.label = sljit_emit_label(m_compiler);
		auto* restore = exit.label;
		auto charge = exit.target.charge;
		if (exit.target.site->exit == NativeBlockExit::ScalarBoundary && exit.target.site->link.guard) {
			// A mismatched callee has not issued CALL. Only its preceding
			// work is paid; an unfunded miss must not enter a patched side.
			sljit_emit_op2(m_compiler, SLJIT_SUB32 | SLJIT_SET_SIG_GREATER, NativeBlockAbi::credit, 0,
				NativeBlockAbi::credit, 0, SLJIT_IMM, exit.target.site->cycles);
			exit.guard = sljit_emit_jump(m_compiler, SLJIT_SIG_GREATER | SLJIT_REWRITABLE_JUMP);
			restore = sljit_emit_label(m_compiler);
			charge = Charge::Paid;
		}
		if (exit.guard) {
			auto& link = exit.target.site->link;
			auto& snapshot = link.guard->snapshot;
			if (exit.map) snapshot.map = snapshotMaps.data() + *exit.map;
			if (exit.hints) snapshot.registerHints = snapshotMaps.data() + *exit.hints;
			sljit_set_label(exit.guard, restore);
			m_workspace.external.push_back({exit.guard, restore, exit.target.site});
		}
		if (exit.map) {
			sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::coldExitOffset,
				SLJIT_IMM, reinterpret_cast<sljit_sw>(snapshotMaps.data() + *exit.map));
			m_workspace.snapshotCalls.push_back(sljit_emit_jump(m_compiler, SLJIT_FAST_CALL));
		}
		BMSX_TRACE_ONLY(if (exit.check != NativeStopReason::GuardReplay) {
			NativeBlockAbi::loadState(m_compiler, SLJIT_R2);
			sljit_emit_op1(m_compiler, SLJIT_MOV_U8, SLJIT_MEM1(SLJIT_R2), offsetof(NativeBlockRunState, coldCheck),
				SLJIT_IMM, u8(exit.check));
		})
		emitPublishedLeave(*exit.target.site, charge);
	}
	const auto& gate = nativeBlockGate();
	const std::array<void*, ColdTransferCount> gateTargets{gate.leaveSegment, gate.publishSegment, gate.leaveInline, gate.publishInline};
	for (size_t index = 0; index < m_workspace.coldTransfers.size(); ++index) {
		const auto& transfers = m_workspace.coldTransfers[index];
		if (transfers.empty()) continue;
		const auto target = sljit_emit_label(m_compiler);
		for (auto* jump : transfers) sljit_set_label(jump, target);
		sljit_emit_ijump(m_compiler, SLJIT_JUMP, SLJIT_IMM, reinterpret_cast<sljit_sw>(gateTargets[index]));
	}
	for (const auto& branch : m_workspace.coldBranches)
		sljit_set_label(branch.jump, m_workspace.coldExits[branch.target].label);
	for (const auto& branch : m_workspace.branches)
		sljit_set_label(branch.jump, m_workspace.entries[branch.target].proven);
	if (!m_workspace.snapshotCalls.empty()) {
		auto* restore = sljit_emit_label(m_compiler);
		for (auto* call : m_workspace.snapshotCalls) sljit_set_label(call, restore);
		sljit_emit_ijump(m_compiler, SLJIT_JUMP, SLJIT_IMM, reinterpret_cast<sljit_sw>(gate.restoreSnapshot));
	}
#if defined(BMSX_NATIVE_DECISION_MAP)
	auto& decisions = m_blocks.front()->region->decisions;
	decisions.reserve(m_workspace.coldBranches.size() + m_workspace.external.size() + m_workspace.spans.size() + m_workspace.notes.size());
#endif
	void* code = sljit_generate_code(m_compiler, 0, nullptr);
	if (!code)
		throw std::bad_alloc();
	codeBytes = sljit_get_generated_code_size(m_compiler);
	for (size_t index = 0; index < m_blocks.size(); ++index) {
		if (m_workspace.entries[index].guarded) m_blocks[index]->m_body = reinterpret_cast<void*>(sljit_get_label_addr(m_workspace.entries[index].guarded));
	}
	for (const auto& branch : m_workspace.external) {
		auto* link = &branch.site->link;
		link->patchAddress = sljit_get_jump_addr(branch.jump);
		link->coldEntry = sljit_get_label_addr(branch.coldEntry);
		link->executableOffset = sljit_get_executable_offset(m_compiler);
	}
#if defined(BMSX_NATIVE_DECISION_MAP)
	const auto host = [&](sljit_jump* jump) { return sljit_get_jump_addr(jump) + sljit_get_executable_offset(m_compiler); };
	for (const auto& branch : m_workspace.coldBranches) {
		const auto& cold = m_workspace.coldExits[branch.target];
		const auto& site = *cold.target.site;
		decisions.push_back({"guard", host(branch.jump), sljit_get_label_abs_addr(cold.label), site.instructionPc(), site.exit, branch.origin, branch.reason});
	}
	for (const auto& b : m_workspace.external)
		decisions.push_back({"link", host(b.jump), sljit_get_label_abs_addr(b.coldEntry), b.site->instructionPc(), b.site->exit, {}});
	for (const auto& row : m_workspace.spans)
		decisions.push_back({"body", sljit_get_label_abs_addr(row.begin), sljit_get_label_abs_addr(row.end), row.pc, NativeBlockExit::Continue, {}});
	for (const auto& n : m_workspace.notes)
		decisions.push_back({n.kind, n.jump ? host(n.jump) : 0, 0, n.pc, n.exit, n.origin, n.reason});
#endif
	return code;
}

} // namespace bmsx
