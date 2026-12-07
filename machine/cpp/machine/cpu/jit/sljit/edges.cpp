#include "machine/cpu/jit/sljit/lowering.h"
#include <bit>
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/sljit/closure_layout.h"

#include <algorithm>

namespace bmsx {
unsigned NativeLowering::edgeWordUses(const NativeIrBlock& block) const {
	for (size_t edge = 0; edge < block.successors.size(); ++edge) if (block.edgeReplay[edge]) {
		const auto& next = m_ir[block.successors[edge]].loop;
		if (block.loop.id != next.id && (!next.captures.empty() || !next.fields.empty()))
			return nativeEdgeWordUses | (1u << 1);
	}
	return nativeEdgeWordUses;
}

void NativeLowering::beginBlock(size_t index) {
	m_current = index;
	m_instruction = 0;
	m_uses.beginBlock(m_ir[index], m_ir[index].instructions.size());
	planWordConstraints(m_ir[index], m_constraints, edgeWordUses(m_ir[index]), m_constants, m_bindings.historyWriteWatches);
	m_terminal = false;
	auto& entry = m_workspace.entries[index];
	entry.planned = true;
	const auto& ir = m_ir[index];
	if (ir.entry == NativeIrBlock::ParentSnapshot) emitSideEntry();
	else if (entry.fallthrough || ir.entry == NativeIrBlock::Local) m_cache.enterBlock(entry.state);
	else emitPublicEntry(index);
	entry.proven = sljit_emit_label(m_compiler);
}

void NativeLowering::emitPublicEntry(size_t index) {
	auto& entry = m_workspace.entries[index];
	const auto& ir = m_ir[index];
	m_cache.enterBlock({});
	entry.guarded = sljit_emit_label(m_compiler);
	// Public entries admit their reachable slot window and their own types
	// before moving registers. Local edges inherit slot admission.
	auto& replay = m_admissionReplays[ir.entryReplay];
	NativeBlockAbi::loadState(m_compiler, SLJIT_R2);
	if (ir.closureReplay)
		fault(sljit_emit_cmp(m_compiler, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R2),
			offsetof(NativeBlockRunState, closure), SLJIT_IMM, m_rootClosure.address), m_admissionReplays[*ir.closureReplay], m_cache.state());
	if (ir.requiredSlots != 0)
		entryCheck<NativeStopReason::EntryWindow>(sljit_emit_cmp(m_compiler, SLJIT_LESS, SLJIT_MEM1(SLJIT_R2),
			offsetof(NativeBlockRunState, registerCapacity), SLJIT_IMM, ir.requiredSlots), replay);
	emitTraceStackCheck(ir.checkedStack, {ir.requiredSlots, 0, static_cast<u16>(std::min<u32>(ir.requiredSlots, UINT16_MAX))}, replay);
	if (m_rootClosure.address) {
		if (ir.requiredCaptures > m_rootClosure.captures) entryCheck<NativeStopReason::EntryCaptures>(sljit_emit_jump(m_compiler, SLJIT_JUMP), replay);
	} else if (ir.requiredCaptures != 0) {
		auto* c = m_compiler;
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), offsetof(NativeBlockRunState, closure));
		NativeBlockAbi::emitRamMask(c, SLJIT_R2, SLJIT_R2, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R2, SLJIT_R2);
		emitClosureCaptureCount(c, SLJIT_R2, SLJIT_R0);
		entryCheck<NativeStopReason::EntryCaptures>(sljit_emit_cmp(c, SLJIT_LESS | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, ir.requiredCaptures), replay);
	}
	auto* shortGrant = sljit_emit_cmp(m_compiler, SLJIT_SIG_LESS_EQUAL | SLJIT_32, NativeBlockAbi::credit, 0, SLJIT_IMM,
		0);
	entryCheck<NativeStopReason::Credit>(shortGrant, replay);
	if (ir.fieldParams.nodesIn) {
		unsigned scratch = 0x7; // HREFK: header, key and tag.
		for (unsigned live = ir.fieldParams.valuesIn | ir.fieldParams.nodesIn; live; live &= live - 1) {
			const auto& lookup = ir.fieldParams.fields[std::countr_zero(live)].lookup;
			if (lookup.prototype || !lookup.hash.count) { scratch |= 0x8; break; }
		}
		m_cache.reserveScratch(scratch); // HREF additionally needs the collision-chain base.
	}
	emitEntryProofs(index);
	m_cache.reserveScratch(0);
	m_cache.transferTo(entry.state, SLJIT_R2, SLJIT_FR2, 0, 0, ir.tableRefsIn());
}

void NativeLowering::emitEntryProofs(size_t index) {
	const auto& ir = m_ir[index];
	auto& replay = m_admissionReplays[ir.entryReplay];
	emitLoopImports(ir.loop, replay);
	emitFieldParameters(ir.fieldParams, replay);
	for (const auto type : ir.entryTypes)
		entryCheck<NativeStopReason::EntryTag>(m_cache.guard(type.slot, type.tag, SLJIT_R2), replay);
	if (ir.entryAlignment) {
		const auto& access = std::get<NativeMemoryAccess>(ir.instructions.front().operation);
		emitPayload(access.address, SLJIT_R2);
		if (access.displacement != 0)
			sljit_emit_op2(m_compiler, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, access.displacement);
		sljit_emit_op2u(m_compiler, SLJIT_AND32 | SLJIT_SET_Z, SLJIT_R2, 0, SLJIT_IMM, ir.entryAlignment);
		entryCheck<NativeStopReason::EntryAlignment>(sljit_emit_jump(m_compiler, SLJIT_NOT_ZERO), replay);
	}
}

// A linked edge publishes MULTRES only when the trace placed it statically
// (NativeFrameTop::placed). An inherited/runtime MULTRES is already in
// registerTop. There is deliberately no compare: the old "floor" state that
// raised registerTop to a written extent is gone (see NativeFrameTop).
void NativeLowering::emitLinkedTop(NativeFrameTop top) {
	if (!top.exact()) return;
	NativeBlockAbi::loadState(m_compiler, SLJIT_R2);
	sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_MEM1(SLJIT_R2), offsetof(NativeBlockRunState, registerTop),
		SLJIT_IMM, top.value());
}
void NativeLowering::emitLeave(NativeBlockExitSite& exit, Charge charge) {
	m_cache.publish();
	emitPublishedLeave(exit, charge);
}

void NativeLowering::emitPublishedLeave(NativeBlockExitSite& exit, Charge charge) {
	ColdTransfer target = exit.activation ? LeaveInline : Leave;
	if (charge == Charge::Pending && exit.cycles) target = exit.activation ? PublishInline : Publish;
	sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_IMM, reinterpret_cast<sljit_sw>(&exit));
	auto* transfer = sljit_emit_jump(m_compiler, SLJIT_JUMP);
	m_workspace.coldTransfers[target].push_back(transfer);
#if defined(BMSX_NATIVE_DECISION_MAP)
	m_workspace.notes.push_back({"publish", transfer, exit.instructionPc(), exit.exit});
#endif
	m_terminal = true;
}

void NativeLowering::emitExit(NativeBlockExitSite& exit, size_t edge, EdgePosition position, sljit_label** sharedExternal, bool transferred) {
	const auto& block = m_ir[m_current];
	// rec_comp_fixup / BC_JMP / lj_record_ret shrink maxslot only after the operation.
	// Its operands still belong to any replay in the body. Neither the hot
	// PHI shuffle nor the opposite-arm/grant snapshot needs the dead tail.
	if (block.deadAfter.first < block.deadAfter.end) m_cache.discardRange(block.deadAfter.first, block.deadAfter.end);
	if (edge == 0 && block.beforeFusedJump && block.groupEdge != 0) {
		auto& deferred = *sideExit(block.beforeFusedJump);
		fault(sljit_emit_cmp(m_compiler, SLJIT_SIG_LESS_EQUAL | SLJIT_32, NativeBlockAbi::credit, 0, SLJIT_IMM,
			deferred.cycles), deferred, m_cache.state());
	}
	if (block.traceExit == edge) {
		// The cold restore and the patched child see the same register file.
		// Exhaustion is NOT a hot guard and must never jump to the child.
		sljit_emit_op2(m_compiler, SLJIT_SUB32 | SLJIT_SET_SIG_GREATER, NativeBlockAbi::credit, 0,
			NativeBlockAbi::credit, 0, SLJIT_IMM, exit.cycles);
		auto* link = sljit_emit_jump(m_compiler, SLJIT_SIG_GREATER | SLJIT_REWRITABLE_JUMP);
		fault(sljit_emit_jump(m_compiler, SLJIT_JUMP), exit, m_cache.state(), Charge::Paid);
		auto& cold = m_workspace.coldExits[m_workspace.coldBranches.back().target];
		cold.guard = link;
		m_terminal = true;
		return;
	}
	const auto target = block.successors[edge];
	const bool carried = block.groupEdge == edge;
	if (transferred && !carried) {
		// The call guards already established that the receiving group has credit.
		sljit_emit_op2(m_compiler, SLJIT_SUB32, NativeBlockAbi::credit, 0, NativeBlockAbi::credit, 0, SLJIT_IMM, exit.cycles);
	}
	const bool completed = transferred || exit.exit == NativeBlockExit::CompletedCall;
	if (target != m_blocks.size() && (completed || exit.exit == NativeBlockExit::Continue)) {
		const auto& source = m_cache.state();
		const auto& successor = m_ir[target];
		const auto replayId = block.edgeReplay[edge];
		if (!completed && !carried) {
			sljit_emit_op2(m_compiler, SLJIT_SUB32 | SLJIT_SET_SIG_LESS_EQUAL, NativeBlockAbi::credit, 0,
				NativeBlockAbi::credit, 0, SLJIT_IMM, exit.cycles);
			fault(sljit_emit_jump(m_compiler, SLJIT_SIG_LESS_EQUAL), exit, source, Charge::Paid);
		}
		auto& entry = m_workspace.entries[target];
		if (replayId) {
			auto& replay = m_admissionReplays[*replayId];
			if (block.loop.id != successor.loop.id) {
				// Those frame offsets will acquire new definitions even if a
				// later import guard fails. Release their borrowers first.
				m_cache.releaseLoopImports();
				emitLoopImports(successor.loop, replay);
			}
			if (!block.provesEntryTo(target)) {
				for (const auto type : successor.entryTypes)
					fault(m_cache.guard(type.slot, type.tag, SLJIT_R2), replay, source);
			}
			for (unsigned mask = block.fieldParams.edgeTagGuards[edge]; mask; mask &= mask - 1) {
				const auto f = std::countr_zero(mask);
				m_cache.emitTag(NATIVE_LOCAL_VALUE_HOMES + f, SLJIT_R2, NativeRegisterCache::Bank::Retained);
				fault(sljit_emit_cmp(m_compiler, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0,
					SLJIT_IMM, static_cast<u8>(*successor.fieldParams.types[f])), replay, source);
			}
		}
		// All guards (including grant exhaustion and imports) above have
		// their full snapshots. Only the admitted successor may now kill
		// definitions which it overwrites before its first observation.
		// An independent entry consumes a physical incoming extent; private
		// successors (including the peeled header) inherit the snapshot.
		if (successor.entry == NativeIrBlock::Public) emitLinkedTop(exit.top);
		for (size_t k = entry.firstOverwrite; k < entry.overwriteEnd; ++k) {
			const auto [first, end] = m_workspace.entryOverwrites[k];
			m_cache.discardRange(first, end);
		}
		// The first incoming edge fixes the live locations, not their values.
		// All later predecessors (and the public entry) parallel-move into them.
		if (!entry.planned) {
			entry.planned = true;
			entry.state = source;
			// Only the entry contract establishes exact tags. Other live
			// payloads retain their locations without constraining their tags.
			// A public admission loads clean lanes. With a single native
			// predecessor no other path can turn a clean lane into an exit obligation.
			const bool merge = successor.incoming > 1;
			// Only a single private predecessor supplies all slot definitions.
			// A public dispatch (or a join) can assume only its admitted tags.
			if ((successor.entry == NativeIrBlock::Public) || merge) {
				entry.state.recovery = {};
				for (const auto [slot, tag] : successor.entryTypes) {
					const auto key = NativeSlotRecovery::lane(slot, true);
					if (merge || m_workspace.recipes.get(source.recovery, key).kind
						|| std::ranges::any_of(source.registers, [&](const auto& b) {
							return b.bank == NativeRegisterCache::Bank::Guest && b.slot == slot && b.tagLane && b.dirty;
						}))
						entry.state.recovery = m_workspace.recipes.bind(entry.state.recovery, key, {NativeRecoverySource::Immediate, u8(tag)});
				}
			}
			for (auto& binding : entry.state.registers) {
				if (binding.slot < 0) continue;
				// Liveness includes semantic exits and the pre-folded graph.
				// Neither gives the public entry permission to load a slot.
				if (binding.bank == NativeRegisterCache::Bank::HashBase) {
					if (merge || successor.entry == NativeIrBlock::Public) binding = {};
					continue;
				}
				if (binding.bank == NativeRegisterCache::Bank::TableRef) {
					if (!(successor.tableRefsIn() & (1u << binding.slot)))
						binding = {};
					else binding.dirty |= merge;
					continue;
				}
				if (binding.bank == NativeRegisterCache::Bank::Retained) {
					if (!((unsigned(successor.fieldParams.valuesIn) << NATIVE_LOCAL_VALUE_HOMES) & (1u << binding.slot))) {
						binding = {}; continue;
					}
					const auto f = binding.slot - NATIVE_LOCAL_VALUE_HOMES;
					const bool needsTag = successor.fieldParams.tagsIn & (1u << f);
					binding.tag = successor.fieldParams.types[f];
					if (binding.tagLane && (binding.tag || !needsTag)) { binding = {}; continue; }
					binding.dirty |= merge;
					binding.homeTagDirty = (merge || binding.homeTagDirty) && needsTag && !binding.tagLane && binding.tag.has_value();
					continue;
				}
				if (static_cast<u32>(binding.slot) >= successor.requiredSlots
					|| (!binding.dirty && !m_uses.entryReads(target, binding.slot))) {
					binding = {};
					continue;
				}
				const auto type = std::ranges::lower_bound(successor.entryTypes, binding.slot, {}, &NativeSlotType::slot);
				if (type != successor.entryTypes.end() && type->slot == binding.slot) binding.tag = type->tag;
				else if ((successor.entry == NativeIrBlock::Public) || merge) binding.tag.reset();
				binding.dirty |= merge;
				if (binding.tagLane && binding.tag) binding = {}; // Entry proof supplies the tag.
			}
		}
		m_cache.transferTo(entry.state, SLJIT_R2, SLJIT_FR2, unsigned(successor.fieldParams.valuesIn) << NATIVE_LOCAL_VALUE_HOMES,
			unsigned(successor.fieldParams.tagsIn) << NATIVE_LOCAL_VALUE_HOMES, successor.tableRefsIn());
		if (position == EdgePosition::Tail && target == m_current + 1) entry.fallthrough = true;
		else m_workspace.branches.push_back({sljit_emit_jump(m_compiler, SLJIT_JUMP), target});
		m_terminal = true;
		return;
	}
	if (exit.exit != NativeBlockExit::Continue || exit.activation) {
		emitLeave(exit, transferred ? Charge::Paid : Charge::Pending);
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
	// asm_tail_link: after the last inlined RET, the physical caller and
	// its return slots are already in place. Its transfer paid the complete
	// prefix above and proved positive remaining credit. Link without
	// publishing the activation to the dispatcher or debiting it twice.
	emitLinkedTop(exit.top);
	if (!transferred) {
		sljit_emit_op2(m_compiler, SLJIT_SUB32 | SLJIT_SET_SIG_GREATER, NativeBlockAbi::credit, 0,
			NativeBlockAbi::credit, 0, SLJIT_IMM, exit.cycles);
	}
	auto* jump = sljit_emit_jump(m_compiler, (transferred ? SLJIT_JUMP : SLJIT_SIG_GREATER) | SLJIT_REWRITABLE_JUMP);
	auto* coldEntry = sljit_emit_label(m_compiler);
	sljit_set_label(jump, coldEntry);
	m_workspace.external.push_back({jump, coldEntry, &exit});
	emitPublishedLeave(exit, Charge::Paid);
}

} // namespace bmsx
