#include "machine/cpu/jit/sljit/lowering.h"

#include <algorithm>
#include "machine/cpu/jit/runtime/execution.h"

namespace bmsx {
void NativeLowering::beginBlock(size_t index) {
	m_current = index;
	m_instruction = 0;
	// The imported layout is independent of the last physically emitted arm.
	// Start without reservations so its first operation reconciles every fixed use.
	m_cache.reserveScratch(0);
	m_uses.beginBlock(m_ir[index].instructions);
	m_workspace.constraints.resize(m_ir[index].instructions.size());
	planWordConstraints(m_ir[index].instructions, m_workspace.constraints);
	m_terminal = false;
	auto& entry = m_workspace.entries[index];
	entry.planned = true;
	const auto& ir = m_ir[index];
	m_admittedSlots = ir.requiredSlots;
	if (entry.fallthrough) m_cache.setState(entry.registers);
	else emitPublicEntry(index);
	entry.proven = sljit_emit_label(m_compiler);
}

void NativeLowering::emitPublicEntry(size_t index) {
	auto& entry = m_workspace.entries[index];
	const auto& ir = m_ir[index];
	m_cache.setState({});
	entry.guarded = sljit_emit_label(m_compiler);
	// Public entries admit their reachable slot window and their own types
	// before moving registers. Same-basis local edges inherit slot admission.
	auto& replay = m_admissionReplays[ir.entryReplay];
	if (ir.requiredSlots != 0) {
		sljit_emit_op2(m_compiler, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_MEM1(NativeBlockAbi::state),
			offsetof(NativeBlockRunState, registerBase), SLJIT_IMM, ir.requiredSlots);
		fault(sljit_emit_cmp(m_compiler, SLJIT_LESS | SLJIT_32, SLJIT_MEM1(NativeBlockAbi::state),
			offsetof(NativeBlockRunState, windowWidth), SLJIT_R2, 0), replay, m_cache.state());
	}
	entry.windowAdmitted = ir.requiredSlots != 0 ? sljit_emit_label(m_compiler) : entry.guarded;
	auto* shortGrant = sljit_emit_cmp(m_compiler, SLJIT_SIG_LESS_EQUAL | SLJIT_32, NativeBlockAbi::budget, 0, SLJIT_IMM,
		ir.admissionCycles);
	fault(shortGrant, replay, m_cache.state());
	for (const auto type : ir.entryTypes)
		fault(m_cache.guard(type.slot, type.tag, SLJIT_R2), replay, m_cache.state());
	if (ir.entryAlignment) {
		emitPayload(std::get<NativeMemoryAccess>(ir.instructions.front().operation).address, SLJIT_R2);
		sljit_emit_op2u(m_compiler, SLJIT_AND32 | SLJIT_SET_Z, SLJIT_R2, 0, SLJIT_IMM, ir.entryAlignment);
		fault(sljit_emit_jump(m_compiler, SLJIT_NOT_ZERO), replay, m_cache.state());
	}
	m_cache.transferTo(entry.registers, SLJIT_R2, SLJIT_FR2);
}

void NativeLowering::emitLeave(NativeBlockExitSite& exit, Charge charge) {
	m_cache.publish();
	emitPublishedLeave(exit, charge);
}

void NativeLowering::emitPublishedLeave(NativeBlockExitSite& exit, Charge charge) {
	sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_IMM, reinterpret_cast<sljit_sw>(&exit));
	m_workspace.coldTransfers[charge == Charge::Pending && exit.cycles != 0 ? Publish : Leave]
		.push_back(sljit_emit_jump(m_compiler, SLJIT_JUMP));
	m_terminal = true;
}

void NativeLowering::lowerOperation(const NativeRegisterJump& jump, const NativeInstruction&) {
	auto& exit = m_blocks[m_current]->terminal;
	if (!m_bindings.cpu) {
		emitLeave(exit, Charge::Pending);
		return;
	}
	m_cache.publish();
	auto* c = m_compiler;
	auto [target, targetOffset] = m_cache.wordOperand(jump.target, SLJIT_R2);
	if (target & SLJIT_MEM) {
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, target, targetOffset);
		target = SLJIT_R2;
	}

	sljit_emit_op2(c, SLJIT_SUB32 | SLJIT_SET_SIG_LESS_EQUAL, NativeBlockAbi::budget, 0,
		NativeBlockAbi::budget, 0, SLJIT_IMM, exit.cycles);
	auto* expired = sljit_emit_jump(c, SLJIT_SIG_LESS_EQUAL);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_IMM, reinterpret_cast<sljit_sw>(exit.indirectTarget));
	auto* differentPc = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, target, 0,
		SLJIT_MEM1(SLJIT_R0), offsetof(NativeIndirectTarget, pc));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_MEM1(NativeBlockAbi::state), offsetof(NativeCpuRunState, codeRoot));
	auto* differentRoot = sljit_emit_cmp(c, SLJIT_NOT_EQUAL, SLJIT_R1, 0,
		SLJIT_MEM1(SLJIT_R0), offsetof(NativeIndirectTarget, root));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R0), offsetof(NativeIndirectTarget, cell));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R3), 0);
	auto* retired = sljit_emit_cmp(c, SLJIT_EQUAL, SLJIT_R3, 0, SLJIT_IMM, 0);
	if (jump.link >= 0) {
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(NativeBlockAbi::words), jump.link * sizeof(u32),
			SLJIT_IMM, exit.nextPc);
		if constexpr (std::endian::native == std::endian::big)
			sljit_emit_op1(c, SLJIT_REV32, SLJIT_MEM1(NativeBlockAbi::words), jump.link * sizeof(u32),
				SLJIT_MEM1(NativeBlockAbi::words), jump.link * sizeof(u32));
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_MEM1(NativeBlockAbi::tags), jump.link,
			SLJIT_IMM, static_cast<int>(ValueTag::Integer));
	}
#if defined(BMSX_NATIVE_GATE_PROFILE)
	constexpr auto count = offsetof(NativeCpuRunState, directRegisterJumpResumes);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_MEM1(NativeBlockAbi::state), count,
		SLJIT_MEM1(NativeBlockAbi::state), count, SLJIT_IMM, 1);
#endif
	sljit_emit_ijump(c, SLJIT_JUMP, SLJIT_R3, 0);
	auto* miss = sljit_emit_label(c);
	for (auto* branch : {expired, differentPc, differentRoot, retired}) sljit_set_label(branch, miss);
	// Only a miss needs the sampled PC in the shared gate's fixed register.
	if (target != SLJIT_R2) sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, target, 0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_IMM, reinterpret_cast<sljit_sw>(&exit));
	m_workspace.coldTransfers[RegisterJump].push_back(sljit_emit_jump(c, SLJIT_JUMP));
	m_terminal = true;
}

void NativeLowering::emitExit(NativeBlockExitSite& exit, size_t edge, EdgePosition position, sljit_label** sharedExternal) {
	const auto& block = m_ir[m_current];
	const auto target = block.successors[edge];
	if (target != m_blocks.size() && exit.exit == NativeBlockExit::Continue) {
		const auto& source = m_cache.state();
		const auto& successor = m_ir[target];
		const auto replayId = block.edgeReplay[edge];
		if (successor.admissionCycles != 0) {
			sljit_emit_op2(m_compiler, SLJIT_SUB32, NativeBlockAbi::budget, 0,
				NativeBlockAbi::budget, 0, SLJIT_IMM, exit.cycles);
			fault(sljit_emit_cmp(m_compiler, SLJIT_SIG_LESS_EQUAL | SLJIT_32,
				NativeBlockAbi::budget, 0, SLJIT_IMM, successor.admissionCycles),
				m_admissionReplays[*replayId], source, Charge::Paid, &exit);
		} else {
			sljit_emit_op2(m_compiler, SLJIT_SUB32 | SLJIT_SET_SIG_LESS_EQUAL, NativeBlockAbi::budget, 0,
				NativeBlockAbi::budget, 0, SLJIT_IMM, exit.cycles);
			fault(sljit_emit_jump(m_compiler, SLJIT_SIG_LESS_EQUAL), exit, source, Charge::Paid);
		}
		auto& entry = m_workspace.entries[target];
		if (replayId) {
			auto& replay = m_admissionReplays[*replayId];
			if (edge == 0 && block.rebasedAdmissionSlots > m_admittedSlots) {
				sljit_emit_op2(m_compiler, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_MEM1(NativeBlockAbi::state),
					offsetof(NativeBlockRunState, registerBase), SLJIT_IMM, block.rebasedAdmissionSlots);
				fault(sljit_emit_cmp(m_compiler, SLJIT_LESS | SLJIT_32, SLJIT_MEM1(NativeBlockAbi::state),
					offsetof(NativeBlockRunState, windowWidth), SLJIT_R2, 0), replay, source, Charge::Paid);
			}
			if (!block.provesEntryTo(target))
				for (const auto type : successor.entryTypes)
					fault(m_cache.guard(type.slot, type.tag, SLJIT_R2), replay, source);
		}
		// The first incoming edge fixes the live locations, not their values.
		// All later predecessors (and the public entry) parallel-move into them.
		if (!entry.planned) {
			entry.planned = true;
			entry.registers = source;
			// Only the entry contract establishes exact tags. Other live
			// payloads retain their locations without constraining their tags.
			for (auto& binding : entry.registers) {
				if (binding.guest < 0) continue;
				// Liveness includes semantic exits and the pre-folded graph.
				// Neither gives the public entry permission to load a slot.
				if (static_cast<u32>(binding.guest) >= successor.requiredSlots || !m_uses.entryReads(target, binding.guest)) {
					binding = {};
					continue;
				}
				const auto type = std::ranges::lower_bound(successor.entryTypes, binding.guest, {}, &NativeSlotType::slot);
				binding.tag = type != successor.entryTypes.end() && type->slot == binding.guest
					? std::optional(type->tag) : std::nullopt;
				binding.dirty = true; // Another edge can bring a dirty payload.
				if (binding.tagLane) {
					if (binding.tag) binding = {}; // Entry proof supplies the tag.
				} else binding.immediateTagDirty = binding.tag.has_value();
			}
		}
		m_cache.transferTo(entry.registers, SLJIT_R2, SLJIT_FR2);
		if (position == EdgePosition::Tail && target == m_current + 1) entry.fallthrough = true;
		else m_workspace.branches.push_back({sljit_emit_jump(m_compiler, SLJIT_JUMP), target});
		m_terminal = true;
		return;
	}
	if (exit.exit != NativeBlockExit::Continue) {
		emitLeave(exit, Charge::Pending);
		return;
	}
	// Separately published regions have independent maps. Publish only here;
	// the receiving public entry will admit its own guarded representation.
	m_cache.publish();
	// Distinct cache-publication arms share one patchable branch per link.
	if (sharedExternal) {
		if (*sharedExternal) {
			sljit_set_label(sljit_emit_jump(m_compiler, SLJIT_JUMP), *sharedExternal);
			m_terminal = true;
			return;
		}
		*sharedExternal = sljit_emit_label(m_compiler);
	}
	sljit_emit_op2(m_compiler, SLJIT_SUB32 | SLJIT_SET_SIG_GREATER, NativeBlockAbi::budget, 0,
		NativeBlockAbi::budget, 0, SLJIT_IMM, exit.cycles);
	// Positive grants can take the patched edge without loading the exit
	// descriptor. An expired grant or withdrawn target enters the same stub.
	auto* jump = sljit_emit_jump(m_compiler, SLJIT_SIG_GREATER | SLJIT_REWRITABLE_JUMP);
	auto* coldEntry = sljit_emit_label(m_compiler);
	sljit_set_label(jump, coldEntry);
	// A pure Continue link keeps the activation. It carries the remaining
	// proven extent at the outgoing basis; the destination still checks every other entry condition.
	m_workspace.external.push_back({jump, coldEntry, &exit, m_admittedSlots});
	emitPublishedLeave(exit, Charge::Paid);
}

} // namespace bmsx
