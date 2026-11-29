#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/gate.h"

#include <bit>

#include <algorithm>
#include <new>
#if defined(BMSX_NATIVE_IR_TRACE)
#include <cstdio>
#include <iomanip>
#include "machine/cpu/jit/ir/dump.h"
#include <sstream>
#endif
#include "machine/common/numeric.h"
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
	ramMisses.clear();
	localIoWrites.clear();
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

std::pair<sljit_s32, sljit_sw> NativeLowering::readWordOperand(int selector, sljit_s32 scratch) {
	if (selector >= 0) return m_cache.wordOperand(selector, scratch);
	if (const auto constant = nativeImageConstant(m_constants, -selector - 1))
		return {SLJIT_IMM, toSignedWord(valuePayload(*constant))};
	emitPoolWord(-selector - 1, scratch);
	return {scratch, 0};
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
	sljit_emit_op1(c, SLJIT_MOV_P, word, 0, SLJIT_MEM1(NativeBlockAbi::state), base + ConstValueSpan::wordsOffset());
	sljit_emit_op1(c, SLJIT_MOV32, word, 0, SLJIT_MEM1(word), index * sizeof(u32));
	if constexpr (std::endian::native == std::endian::big) {
		auto* hostPool = sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_MEM1(NativeBlockAbi::state),
			base + ConstValueSpan::ramOffset(), SLJIT_IMM, 0);
		sljit_emit_op1(c, SLJIT_REV32, word, 0, word, 0);
		sljit_set_label(hostPool, sljit_emit_label(c));
	}
}

void NativeLowering::emitPoolTag(u32 index, sljit_s32 tag) {
	auto* c = m_compiler;
	if (const auto constant = nativeImageConstant(m_constants, index)) {
		sljit_emit_op1(c, SLJIT_MOV32, tag, 0, SLJIT_IMM, static_cast<u8>(valueTag(*constant)));
		return;
	}
	sljit_emit_op1(c, SLJIT_MOV_P, tag, 0, SLJIT_MEM1(NativeBlockAbi::state),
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
void NativeLowering::fault(sljit_jump* jump, NativeBlockExitSite& site, const State& state, Charge charge, NativeBlockExitSite* exhausted) {
	// Several guards of one guest operation can publish the same state.
	if (!jump) return;
	const SemanticExit target{&site, charge, exhausted};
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
void NativeLowering::lowerOperation(const NativeMove& instruction, const NativeInstruction&) {
	const auto mode = instruction.conversion;
	if (mode == ValueMoveKind::Copy) {
		if (instruction.result == instruction.source) return;
		if (!instruction.sourceTag) {
			emitRawLoad(instruction.source, SLJIT_R0, SLJIT_R1);
			emitRawStore(instruction.result, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, instruction.result));
			return;
		}
		const auto source = readTyped(instruction.source, *instruction.sourceTag);
		const auto target = m_cache.write(instruction.result, source.tag);
		if (source.reg != target.reg) {
			if (source.tag == ValueTag::Float)
				sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, target.reg, 0, source.reg, 0);
			else
				sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, source.reg, 0);
		}
		return;
	}
	if (mode == ValueMoveKind::Tag) {
		if (instruction.sourceTag) {
			emitConstant(instruction.result, valueInteger(static_cast<u8>(*instruction.sourceTag)));
		} else {
			emitTag(instruction.source, SLJIT_R0);
			const auto target = m_cache.write(instruction.result, ValueTag::Integer);
			if (target.reg != SLJIT_R0)
				sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, SLJIT_R0, 0);
		}
		return;
	}
	if (instruction.sourceTag) {
		// The proven lane already holds the raw bits. Move directly to
		// the destination register class rather than through a scratch.
		const auto source = readTyped(instruction.source, *instruction.sourceTag);
		const auto target = m_cache.write(instruction.result,
			mode == ValueMoveKind::Payload ? ValueTag::Integer : ValueTag::Float);
		const bool fromFloat = source.tag == ValueTag::Float;
		const bool toFloat = target.tag == ValueTag::Float;
		if (fromFloat != toFloat) {
			const auto freg = fromFloat ? source.reg : target.reg;
			const auto word = fromFloat ? target.reg : source.reg;
			sljit_emit_fcopy(m_compiler, fromFloat ? SLJIT_COPY32_FROM_F32 : SLJIT_COPY32_TO_F32, freg, word);
		} else if (source.reg != target.reg) {
			if (toFloat) sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, target.reg, 0, source.reg, 0);
			else sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, source.reg, 0);
		}
		return;
	}
	if (mode == ValueMoveKind::Payload) {
		emitPayload(instruction.source, SLJIT_R0);
		const auto target = m_cache.write(instruction.result, ValueTag::Integer);
		if (target.reg != SLJIT_R0)
			sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, SLJIT_R0, 0);
		return;
	}
	emitPayload(instruction.source, SLJIT_R0);
	const auto target = m_cache.write(instruction.result, ValueTag::Float);
	sljit_emit_fcopy(m_compiler, SLJIT_COPY32_TO_F32, target.reg, SLJIT_R0);
}

void NativeLowering::lowerOperation(const NativeWindowMove& move, const NativeInstruction& row) {
	auto* c = m_compiler;
	constexpr auto state = NativeBlockAbi::state, words = NativeBlockAbi::words, tags = NativeBlockAbi::tags;
	constexpr auto width = offsetof(NativeBlockRunState, windowWidth);
	constexpr auto basis = offsetof(NativeBlockRunState, registerBase);
	if (move.kind == ValueMoveKind::ReadBase) {
		const auto result = m_cache.write(move.a, ValueTag::Integer);
		sljit_emit_op1(c, SLJIT_MOV32, result.reg, 0, SLJIT_MEM1(state), basis);
		return;
	}
	if (move.kind == ValueMoveKind::SetBase || move.kind == ValueMoveKind::AddBase) {
		const bool relative = move.kind == ValueMoveKind::AddBase;
		const int displacement = static_cast<i16>(move.b);
		if (relative) {
			if (displacement == 0) return;
			sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_MEM1(state), basis, SLJIT_IMM, displacement);
		} else {
			emitPayload(move.b, SLJIT_R2);
			sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_MEM1(state), basis);
		}
		if (!relative || displacement < 0 || static_cast<u32>(displacement) > m_admittedSlots)
			fault(sljit_emit_cmp(c, SLJIT_GREATER | SLJIT_32, SLJIT_R2, 0, SLJIT_MEM1(state), width), *sideExit(row.slow), m_cache.state());
		// On the successful edge, moving back k slots exposes k more slots;
		// an absolute basis establishes no such relationship.
		m_admittedSlots = relative ? static_cast<u32>(std::max(0, static_cast<int>(m_admittedSlots) - displacement)) : 0;
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(state), basis, SLJIT_R2, 0);
		if (!relative) {
			m_cache.publish();
			m_cache.discardRange(0, std::numeric_limits<int>::max());
			sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_R1, 0);
			sljit_emit_op1(c, SLJIT_MOV_S32, SLJIT_R2, 0, SLJIT_R2, 0);
		} else {
			m_cache.rebase(displacement);
		}
		const auto delta = relative ? SLJIT_IMM : SLJIT_R2;
		const auto offset = relative ? displacement : 0;
		sljit_emit_op2(c, SLJIT_ADD, tags, 0, tags, 0, delta, offset);
		if (!relative) sljit_emit_op2(c, SLJIT_SHL, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, 2);
		sljit_emit_op2(c, SLJIT_ADD, words, 0, words, 0, delta, 4 * offset);
		return;
	}
	const bool indexedWrite = move.kind == ValueMoveKind::WriteIndexed;
	// A dynamic source may alias any cached lane. Writes also invalidate
	// the physical identity of any cached destination after sampling both inputs.
	m_cache.publish();
	emitPayload(indexedWrite ? move.a : move.b, SLJIT_R2);
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, SLJIT_MEM1(state), width, SLJIT_MEM1(state), basis);
	fault(sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_R1, 0), *sideExit(row.slow), m_cache.state());
	if (indexedWrite) {
		emitRawLoad(move.b, SLJIT_R0, SLJIT_R1);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM2(words, SLJIT_R2), 2, SLJIT_R0, 0);
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM2(tags, SLJIT_R2), 0, SLJIT_R1, 0);
		m_cache.discardRange(0, std::numeric_limits<int>::max());
	} else {
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM2(words, SLJIT_R2), 2);
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R1, 0, SLJIT_MEM2(tags, SLJIT_R2), 0);
		emitRawStore(move.a, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, move.a));
	}
}

void NativeLowering::lowerOperation(const NativeNot& instruction, const NativeInstruction&) {
	if (instruction.sourceTruthy)
		emitConstant(instruction.result, valueBool(!*instruction.sourceTruthy));
	else {
		emitTag(instruction.source, SLJIT_R1);
		constexpr auto falseTag = static_cast<u8>(ValueTag::False), trueTag = static_cast<u8>(ValueTag::True);
		static_assert(trueTag == falseTag + 1);
		sljit_emit_op2u(m_compiler, SLJIT_SUB32 | SLJIT_SET_LESS, SLJIT_R1, 0, SLJIT_IMM, trueTag);
		sljit_emit_op_flags(m_compiler, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_LESS);
		sljit_emit_op2(m_compiler, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, falseTag);
		sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, 0);
		emitRawStore(instruction.result, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, instruction.result));
	}
}

void NativeLowering::lowerOperation(const NativeReplay&, const NativeInstruction& row) {
	fault(sljit_emit_jump(m_compiler, SLJIT_JUMP), *sideExit(row.replay), m_cache.state());
	m_terminal = true;
}

void NativeLowering::lowerOperation(const NativeJump& jump, const NativeInstruction& row) {
	if (jump.link >= 0)
		emitConstant(static_cast<NativeSlot>(jump.link), valueInteger(toSignedWord(row.pc + u32{row.width} * INSTRUCTION_BYTES)));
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
#if defined(BMSX_NATIVE_IR_TRACE)
	auto* first = m_traceLowering ? sljit_emit_label(m_compiler) : nullptr;
#endif
	m_cache.beginInstruction([&](int guest) { return m_uses.nextRead(m_instruction - 1, guest); });

	m_cache.applyConstraints(m_workspace.constraints[m_instruction - 1]);
	std::visit([&](const auto& op) {
		lowerOperation(op, source);
	}, source.operation);
#if defined(BMSX_NATIVE_IR_TRACE)
	if (first) {
		const auto& block = m_ir[m_current];
		const bool fusedJump = block.hasFusedJump && &source == &block.instructions.back();
		m_loweringRanges.push_back({source.pc, fusedJump ? "compare-jump" : nativeIrOperationName(source),
			fusedJump ? 2u : 1u, first, sljit_emit_label(m_compiler)});
	}
#endif
}

#if defined(BMSX_NATIVE_IR_TRACE)
void NativeLowering::writeLoweringTrace(const void* code, size_t codeBytes) const {
	auto start = static_cast<sljit_uw>(SLJIT_FUNC_ADDR(code));
#if defined(SLJIT_CONFIG_ARM_THUMB2) && SLJIT_CONFIG_ARM_THUMB2
	start &= ~sljit_uw{1};
#endif
	std::ostringstream out;
	out << "native-lowering pc=" << m_ir.front().firstPc << " bytes=" << codeBytes << '\n';
	for (const auto& range : m_loweringRanges)
		out << "native-lowering-row " << range.pc << ' ' << range.kind << ' ' << range.guestInstructions << ' '
			<< sljit_get_label_abs_addr(range.first) - start << ' '
			<< sljit_get_label_abs_addr(range.end) - start << '\n';
	out << "native-lowering-code ";
	out << std::hex << std::setfill('0');
	for (const auto byte : std::span(reinterpret_cast<const u8*>(start), codeBytes))
		out << std::setw(2) << unsigned(byte);
	out << '\n';
	const auto trace = std::move(out).str();
	std::fwrite(trace.data(), 1, trace.size(), stderr);
}
#endif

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
		if (!entry.fallthrough) continue;
		emitPublicEntry(i);
		sljit_set_label(sljit_emit_jump(m_compiler, SLJIT_JUMP), entry.proven);
	}
	emitRamMisses();
	emitNumericWordMisses();
	emitLocalIoWrites();
	// Cold exits carry their descriptor in R0. Share the absolute transfer
	// to each gate entry; individual stubs only need a local branch.
	auto& coldTransfers = m_workspace.coldTransfers;
	const auto dispatchCold = [&](Charge charge) {
		coldTransfers[charge == Charge::Pending ? Publish : Leave].push_back(sljit_emit_jump(m_compiler, SLJIT_JUMP));
	};
	const auto leaveCold = [&](const NativeBlockExitSite& site, Charge charge) {
		sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_IMM, reinterpret_cast<sljit_sw>(&site));
		dispatchCold(site.cycles == 0 ? Charge::Paid : charge);
	};
	// Share the stores only when the same host registers own the same
	// dirty guest planes. Stage the descriptor in a frame slot because
	// any scratch register can still contain an unpublished guest value.
	auto& coldExits = m_workspace.coldExits;
	constexpr size_t publicationLookback = 16;
	for (size_t i = 0; i < coldExits.size(); ++i) {
		auto& exit = coldExits[i];
		if (exit.target.exhausted || m_cache.samePublication(exit.state, State{})) continue;
		for (size_t j = i; j > (i > publicationLookback ? i - publicationLookback : 0);) {
			auto& candidate = coldExits[--j];
			if (candidate.target.exhausted || candidate.target.charge != exit.target.charge ||
				!m_cache.samePublication(candidate.state, exit.state)) continue;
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
			sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::coldExitOffset,
				SLJIT_IMM, reinterpret_cast<sljit_sw>(exit.target.site));
			if (*exit.publicationOwner != i) {
				sljit_set_label(sljit_emit_jump(m_compiler, SLJIT_JUMP), coldExits[*exit.publicationOwner].publication);
				continue;
			}
			exit.publication = sljit_emit_label(m_compiler);
			m_cache.emitState(exit.state);
			sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::coldExitOffset);
			dispatchCold(exit.target.charge);
			continue;
		}
		m_cache.emitState(exit.state);
		if (exit.target.exhausted) {
			// The hot edge already charged its predecessor. Only a positive
			// short grant replays; an exhausted one ends at the completed edge.
			auto* positive = sljit_emit_cmp(m_compiler, SLJIT_SIG_GREATER | SLJIT_32,
				NativeBlockAbi::budget, 0, SLJIT_IMM, 0);
			leaveCold(*exit.target.exhausted, Charge::Paid);
			sljit_set_label(positive, sljit_emit_label(m_compiler));
		}
		leaveCold(*exit.target.site, exit.target.charge);
	}
	const auto& gate = nativeBlockGate();
	const std::array<void*, ColdTransferCount> gateTargets{gate.leaveSegment, gate.publishSegment, gate.registerJump};
	for (size_t index = 0; index < coldTransfers.size(); ++index) {
		if (coldTransfers[index].empty()) continue;
		const auto target = sljit_emit_label(m_compiler);
		for (auto* jump : coldTransfers[index]) sljit_set_label(jump, target);
		sljit_emit_ijump(m_compiler, SLJIT_JUMP, SLJIT_IMM,
			reinterpret_cast<sljit_sw>(gateTargets[index]));
	}
	for (const auto& branch : m_workspace.coldBranches)
		sljit_set_label(branch.jump, m_workspace.coldExits[branch.target].label);
	for (const auto& branch : m_workspace.branches)
		sljit_set_label(branch.jump, m_workspace.entries[branch.target].proven);
	auto& links = m_blocks.front()->region->m_externalLinks;
	links.resize(m_workspace.external.size());
	void* code = sljit_generate_code(m_compiler, 0, nullptr);
	if (!code)
		throw std::bad_alloc();
	codeBytes = sljit_get_generated_code_size(m_compiler);
#if defined(BMSX_NATIVE_IR_TRACE)
	if (m_traceLowering) writeLoweringTrace(code, codeBytes);
#endif
	for (size_t index = 0; index < m_blocks.size(); ++index) {
		m_blocks[index]->m_requiredSlots = m_ir[index].requiredSlots;
		const auto& entry = m_workspace.entries[index];
		const auto guarded = sljit_get_label_addr(entry.guarded);
		m_blocks[index]->m_windowAdmissionBytes = static_cast<u16>(sljit_get_label_addr(entry.windowAdmitted) - guarded);
		m_blocks[index]->m_body = reinterpret_cast<void*>(guarded);
	}
	for (size_t index = 0; index < links.size(); ++index) {
		const auto& branch = m_workspace.external[index];
		auto& link = links[index];
		link.patchAddress = sljit_get_jump_addr(branch.jump);
		link.executableOffset = sljit_get_executable_offset(m_compiler);
		link.coldEntryOffset = static_cast<i32>(sljit_get_label_addr(branch.coldEntry)
			- (link.patchAddress + link.executableOffset));
		link.admittedSlots = branch.admittedSlots;
		branch.exit->link = &link;
	}
	return code;
}

} // namespace bmsx
