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
	: m_compiler(sljit_create_compiler(nullptr)), m_cache(m_compiler, NativeBlockAbi::words,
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
	ramMisses.clear();
	localIoWrites.clear();
}

NativeLowering::~NativeLowering() {
	m_workspace.clear();
	sljit_free_compiler(m_compiler);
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
	if (selector >= 0) return {m_cache.read(selector), 0};
	emitPoolWord(-selector - 1, scratch);
	return {scratch, 0};
}

void NativeLowering::emitPoolWord(u32 index, sljit_s32 word) {
	auto* c = m_compiler;
	if (const auto constant = nativeImageConstant(m_constants, index)) {
		sljit_emit_op1(c, SLJIT_MOV32, word, 0, SLJIT_IMM, valuePayload(*constant));
		return;
	}
	sljit_emit_op1(c, SLJIT_MOV_P, word, 0, SLJIT_MEM1(NativeBlockAbi::state),
		offsetof(NativeBlockRunState, constants) + ConstantWords::wordsOffset());
	sljit_emit_op1(c, SLJIT_MOV32, word, 0, SLJIT_MEM1(word), index * sizeof(u32));
}

void NativeLowering::lowerOperation(const NativeConstantLoad& load, const NativeInstruction&) {
	emitPoolWord(load.index, SLJIT_R0);
	m_cache.writeWord(load.result, SLJIT_R0);
}

void NativeLowering::emitPayload(int selector, sljit_s32 word) {
	if (selector >= 0)
		m_cache.emitWord(selector, word);
	else
		emitPoolWord(-selector - 1, word);
}

void NativeLowering::emitConstant(int guest, Value value) {
	const bool fp = valueTag(value) == ValueTag::Float;
	const auto target = m_cache.write(guest, fp);
	if (fp) {
		sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, valuePayload(value));
		sljit_emit_fcopy(m_compiler, SLJIT_COPY32_TO_F32, target, SLJIT_R0);
	} else
		sljit_emit_op1(m_compiler, SLJIT_MOV32, target, 0, SLJIT_IMM, valuePayload(value));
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
	if (instruction.result == instruction.source) return;
	emitPayload(instruction.source, SLJIT_R0);
	m_cache.writeWord(instruction.result, SLJIT_R0);
}

void NativeLowering::lowerOperation(const NativeWindowMove& move, const NativeInstruction& row) {
	auto* c = m_compiler;
	constexpr auto state = NativeBlockAbi::state, words = NativeBlockAbi::words;
	constexpr auto width = offsetof(NativeBlockRunState, windowWidth);
	constexpr auto basis = offsetof(NativeBlockRunState, registerBase);
	if (move.kind == ValueMoveKind::ReadBase) {
		const auto result = m_cache.write(move.a);
		sljit_emit_op1(c, SLJIT_MOV32, result, 0, SLJIT_MEM1(state), basis);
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
		emitPayload(move.b, SLJIT_R0);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM2(words, SLJIT_R2), 2, SLJIT_R0, 0);
		m_cache.discardRange(0, std::numeric_limits<int>::max());
	} else {
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM2(words, SLJIT_R2), 2);
		m_cache.writeWord(move.a, SLJIT_R0);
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
