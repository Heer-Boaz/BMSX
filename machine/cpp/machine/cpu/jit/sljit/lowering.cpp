#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/common/numeric.h"

#include <bit>

#include <algorithm>
#include <new>
#include "spec/blua32/instruction_format.h"

namespace bmsx {

NativeLowering::NativeLowering(Workspace& workspace, std::span<const std::unique_ptr<NativeBlock>> blocks,
	const NativeCodeBindings& bindings, std::span<const NativeIrBlock> ir,
	std::span<NativeBlockExitSite> replays, NativeRegisterUses& uses, std::span<const NativeImageConstant> constants)
	: m_compiler(sljit_create_compiler(nullptr)), m_cache(m_compiler, NativeBlockAbi::words, NativeBlockAbi::tags,
													  NativeBlockAbi::wordRegisters, NativeBlockAbi::floatRegisters),
	  m_workspace(workspace), m_blocks(blocks), m_bindings(bindings), m_ir(ir), m_admissionReplays(replays), m_uses(uses),
	  m_constants(constants) {
	if (!m_compiler)
		throw std::bad_alloc();
	sljit_set_context(m_compiler, 0, NativeBlockAbi::signature, NativeBlockAbi::scratches, NativeBlockAbi::saveds,
		NativeBlockAbi::stackBytes);
	planLoopEntries();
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
	entries.clear();
	branches.clear();
	external.clear();
	coldExits.clear();
	coldBranches.clear();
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
	const auto target = m_cache.write(guest, valueTag(value));
	if (target.tag == ValueTag::Float) {
		sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, valuePayload(value));
		sljit_emit_fcopy(m_compiler, SLJIT_COPY32_TO_F32, target.reg, SLJIT_R0);
	} else
		sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, SLJIT_IMM, valuePayload(value));
}
void NativeLowering::fault(sljit_jump* jump, NativeBlockExitSite& site, const State& state, Charge charge) {
	// Several guards of one guest operation can publish the same state.
	if (!jump) return;
	const SemanticExit target{&site, charge};
	for (size_t i = m_workspace.coldExits.size(); i != 0;) {
		const auto& exit = m_workspace.coldExits[--i];
		if (exit.target != target) break;
		if (m_cache.samePublication(exit.state, state)) {
			m_workspace.coldBranches.push_back({jump, i});
			return;
		}
	}
	m_workspace.coldBranches.push_back({jump, m_workspace.coldExits.size()});
	m_workspace.coldExits.push_back({target, state});
}
void NativeLowering::lowerOperation(const NativeForwardedLoad& read, const NativeInstruction&) {
	if (read.lastUse && m_cache.takeRetained(read.home, read.result, read.tag)) return;
	const auto bank = NativeRegisterCache::Bank::Retained;
	if (read.tag) {
		// A resident final use was coalesced above. Load a spilled final
		// use straight into its destination, not into a second binding.
		if (read.lastUse) {
			const auto target = m_cache.write(read.result, *read.tag);
			const sljit_sw offset = NativeBlockAbi::forwardedWords + read.home * sizeof(u32);
			if (*read.tag == ValueTag::Float) sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, target.reg, 0, SLJIT_MEM1(SLJIT_SP), offset);
			else sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, SLJIT_MEM1(SLJIT_SP), offset);
			return;
		}
		const auto source = m_cache.read(read.home, *read.tag, bank);
		const auto target = m_cache.write(read.result, *read.tag);
		if (source.reg == target.reg) return;
		if (*read.tag == ValueTag::Float) sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, target.reg, 0, source.reg, 0);
		else sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, source.reg, 0);
	} else {
		m_cache.emitWord(read.home, SLJIT_R0, bank);
		m_cache.emitTag(read.home, SLJIT_R1, bank);
		emitRawStore(read.result, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, read.result));
	}
}

void NativeLowering::lowerOperation(const NativeMove& instruction, const NativeInstruction& row) {
	const auto mode = instruction.conversion;
	if (mode == ValueMoveKind::Copy) {
		if (instruction.result == instruction.source) return;
		if (!instruction.copyTag) {
			emitRawLoad(instruction.source, SLJIT_R0, SLJIT_R1);
			emitRawStore(instruction.result, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, instruction.result));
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
		auto* falsey = sljit_emit_cmp(
			m_compiler, SLJIT_LESS_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, static_cast<u8>(ValueTag::False));
		sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, static_cast<u8>(ValueTag::False));
		auto* done = sljit_emit_jump(m_compiler, SLJIT_JUMP);
		sljit_set_label(falsey, sljit_emit_label(m_compiler));
		sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, static_cast<u8>(ValueTag::True));
		sljit_set_label(done, sljit_emit_label(m_compiler));
		sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, 0);
		emitRawStore(instruction.result, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, instruction.result));
	}
}

void NativeLowering::lowerOperation(const NativeReplay&, const NativeInstruction& row) {
	fault(sljit_emit_jump(m_compiler, SLJIT_JUMP), *sideExit(row.replay), m_cache.state());
	m_terminal = true;
}

void NativeLowering::lowerOperation(const NativeJump&, const NativeInstruction&) {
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
	++m_instruction;
	if (m_terminal)
		return;
	m_cache.beginInstruction([&](const auto& binding) {
		return binding.bank == NativeRegisterCache::Bank::Guest ? m_uses.nextRead(m_instruction - 1, binding.slot)
			: m_uses.nextRetainedRead(m_instruction - 1, static_cast<u8>(binding.slot));
	});

	m_cache.applyConstraints(m_constraints[m_instruction - 1]);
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
	std::visit([&](const auto& op) {
		lowerOperation(op, source);
	}, source.operation);
}

void NativeLowering::endBlock() {
	if (!m_terminal) {
		m_cache.reserveScratch(nativeEdgeWordUses);
		emitExit(m_blocks[m_current]->terminal);
	}
}
void* NativeLowering::finish(size_t& codeBytes) {
	// Adjacent native bodies share a fallthrough. Only external callers
	// execute the public admission and its register imports.
	for (size_t i = 0; i < m_blocks.size(); ++i) {
		const auto& entry = m_workspace.entries[i];
		if (entry.guarded || m_ir[i].frame) continue;
		emitPublicEntry(i);
		sljit_set_label(sljit_emit_jump(m_compiler, SLJIT_JUMP), entry.proven);
	}
	emitRomReads();
	emitNumericWordMisses();
	emitLocalIoWrites();
	emitStoreBarriers();
	// Share identical cold publications, retaining the baseline CALL/RET
	// precharge and frame-top protocol on their own emitted paths.
	auto& coldExits = m_workspace.coldExits;
	const auto shareable = [&](const ColdExit& exit) {
		return (exit.target.site->activation || (exit.target.site->exit != NativeBlockExit::Call
			&& exit.target.site->exit != NativeBlockExit::Return))
			&& !m_cache.samePublication(exit.state, State{});
	};
	constexpr size_t publicationLookback = 16;
	for (size_t i = 0; i < coldExits.size(); ++i) {
		auto& exit = coldExits[i];
		if (!shareable(exit)) continue;
		for (size_t j = i; j > (i > publicationLookback ? i - publicationLookback : 0);) {
			auto& candidate = coldExits[--j];
			if (!shareable(candidate) || candidate.target.charge != exit.target.charge
				|| bool(candidate.target.site->activation) != bool(exit.target.site->activation)
				|| !m_cache.samePublication(candidate.state, exit.state)) continue;
			const size_t owner = candidate.publicationOwner.value_or(j);
			coldExits[owner].publicationOwner = owner;
			exit.publicationOwner = owner;
			break;
		}
	}
	for (size_t i = 0; i < coldExits.size(); ++i) {
		auto& exit = coldExits[i];
		exit.label = sljit_emit_label(m_compiler);
		if (exit.publicationOwner) {
			// R0 may still contain dirty guest state. Preserve the descriptor
			// outside the register cache until the shared stores finish.
			sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::coldExitOffset,
				SLJIT_IMM, reinterpret_cast<sljit_sw>(exit.target.site));
			if (*exit.publicationOwner != i) {
				sljit_set_label(sljit_emit_jump(m_compiler, SLJIT_JUMP), coldExits[*exit.publicationOwner].publication);
				continue;
			}
			exit.publication = sljit_emit_label(m_compiler);
			m_cache.emitState(exit.state);
			sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::coldExitOffset);
			const bool pending = exit.target.charge == Charge::Pending;
			const auto target = exit.target.site->activation ? (pending ? PublishInline : LeaveInline) : (pending ? Publish : Leave);
			m_workspace.coldTransfers[target].push_back(sljit_emit_jump(m_compiler, SLJIT_JUMP));
			continue;
		}
		m_cache.emitState(exit.state);
		emitPublishedLeave(*exit.target.site, exit.target.charge);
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
	void* code = sljit_generate_code(m_compiler, 0, nullptr);
	if (!code)
		throw std::bad_alloc();
	codeBytes = sljit_get_generated_code_size(m_compiler);
	for (size_t index = 0; index < m_blocks.size(); ++index) {
		if (!m_ir[index].frame) m_blocks[index]->m_body = reinterpret_cast<void*>(sljit_get_label_addr(m_workspace.entries[index].guarded));
	}
	for (const auto& branch : m_workspace.external) {
		branch.link->patchAddress = sljit_get_jump_addr(branch.jump);
		branch.link->coldEntry = sljit_get_label_addr(branch.coldEntry);
		branch.link->executableOffset = sljit_get_executable_offset(m_compiler);
	}
	return code;
}

} // namespace bmsx
