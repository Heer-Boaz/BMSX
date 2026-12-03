#include "machine/cpu/jit/sljit/lowering.h"
#include <bit>
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/sljit/closure_layout.h"

#include <algorithm>

namespace bmsx {
void NativeLowering::planLoopEntries() {
	// An emission-order predecessor cannot choose the map of a root or
	// already emitted loop header. Reserve its live locations before emitting
	// any body, using the same CFG proofs as public entry admission.
	for (size_t source = 0; source < m_ir.size(); ++source)
		for (const size_t target : m_ir[source].successors) {
			if (target == m_ir.size()) continue;
			auto& entry = m_workspace.entries[target];
			++entry.incoming;
			if (target <= source) entry.planned = true;
		}
	for (size_t index = 0; index < m_ir.size(); ++index) {
		auto& entry = m_workspace.entries[index];
		if (!entry.planned) continue;
		const auto& block = m_ir[index];
		m_uses.beginBlock(block.instructions, block.fieldParams.valuesOut);
		planWordConstraints(block.instructions, m_constraints);
		constexpr size_t words = NativeBlockAbi::wordRegisters.size();
		std::array<size_t, words> locations{};
		size_t wordCount = 0;
		for (size_t slot = 0; slot < words; ++slot) {
			if (slot >= NativeBlockAbi::wordCount) {
				const size_t scratch = slot - NativeBlockAbi::wordCount;
				if ((nativeEdgeWordUses & (1u << scratch)) || m_constraints[0].freeUntil[scratch] == 0) continue;
			}
			locations[wordCount++] = slot;
		}
		State integers{}, floats{};
		size_t integerCount = 0, floatCount = 0;
		const auto offer = [&](NativeRegisterCache::Binding binding) {
			const bool fp = binding.tag == ValueTag::Float;
			auto& bank = fp ? floats : integers;
			auto& count = fp ? floatCount : integerCount;
			const auto capacity = fp ? NativeBlockAbi::floatCount : wordCount;
			const auto earlier = [](const auto& left, const auto& right) {
				if (left.nextUse != right.nextUse) return left.nextUse < right.nextUse;
				if (left.tag.has_value() != right.tag.has_value()) return left.tag.has_value();
				return left.slot < right.slot;
			};
			size_t at = 0;
			while (at < count && !earlier(binding, bank[at])) ++at;
			if (at == capacity) return;
			if (count < capacity) ++count;
			for (size_t move = count - 1; move > at; --move) bank[move] = bank[move - 1];
			bank[at] = binding;
		};
		m_uses.forEachEntryRead(index, [&](int guest) {
			if (static_cast<u32>(guest) >= block.requiredSlots) return;
			const auto found = std::ranges::lower_bound(block.entryTypes, guest, {}, &NativeSlotType::slot);
			const auto tag = found != block.entryTypes.end() && found->slot == guest ? std::optional(found->tag) : std::nullopt;
			NativeRegisterCache::Binding binding{.slot = guest, .tag = tag, .dirty = true,
				.immediateTagDirty = tag.has_value(), .nextUse = m_uses.nextRead(0, guest)};
			offer(binding);
		});
		// In particular, a private return can target an earlier emitted
		// block. Its live field parameters compete for registers just like
		// VM values; a spill is not part of the block's entry contract.
		const auto& fields = block.fieldParams;
		for (unsigned live = fields.valuesIn; live; live &= live - 1) {
			const auto f = std::countr_zero(live);
			const int home = NATIVE_LOCAL_VALUE_HOMES + f;
			const auto tag = fields.types[f];
			NativeRegisterCache::Binding binding{.slot = home, .tag = tag, .dirty = true,
				.immediateTagDirty = tag.has_value() && bool(fields.tagsIn & (1u << f)), .nextUse = m_uses.nextRetainedRead(0, home),
				.bank = NativeRegisterCache::Bank::Retained};
			offer(binding);
		}
		for (size_t slot = 0; slot < integerCount; ++slot) entry.registers[locations[slot]] = integers[slot];
		for (size_t slot = 0; slot < floatCount; ++slot) entry.registers[words + slot] = floats[slot];
		// A dynamic value needs a tag lane only when spare word registers can
		// retain it without displacing another live payload.
		size_t location = integerCount;
		for (size_t slot = 0; slot < integerCount && location < wordCount; ++slot) {
			const auto& payload = integers[slot];
			if (payload.tag || (payload.bank == NativeRegisterCache::Bank::Retained
				&& !(fields.tagsIn & (1u << (payload.slot - NATIVE_LOCAL_VALUE_HOMES))))) continue;
			auto tag = payload;
			tag.tagLane = true;
			entry.registers[locations[location++]] = tag;
		}
	}
}

void NativeLowering::beginBlock(size_t index) {
	m_current = index;
	m_instruction = 0;
	// The imported layout is independent of the last physically emitted arm.
	// Start without reservations so its first operation reconciles every fixed use.
	m_cache.reserveScratch(0);
	m_uses.beginBlock(m_ir[index].instructions, m_ir[index].fieldParams.valuesOut);
	planWordConstraints(m_ir[index].instructions, m_constraints, nativeEdgeWordUses);
	m_terminal = false;
	auto& entry = m_workspace.entries[index];
	entry.planned = true;
	const auto& ir = m_ir[index];
	m_decodedPage = m_bindings.decodedPageFor(ir.firstPc);
	if (entry.fallthrough || ir.frame) m_cache.setState(entry.registers);
	else emitPublicEntry(index);
	entry.proven = sljit_emit_label(m_compiler);
}

void NativeLowering::emitPublicEntry(size_t index) {
	auto& entry = m_workspace.entries[index];
	const auto& ir = m_ir[index];
	m_cache.setState({});
	entry.guarded = sljit_emit_label(m_compiler);
	// Public entries admit their reachable slot window and their own types
	// before moving registers. Local edges inherit slot admission.
	auto& replay = m_admissionReplays[ir.entryReplay];
	NativeBlockAbi::loadState(m_compiler, SLJIT_R2);
	if (ir.requiredSlots != 0)
		fault(sljit_emit_cmp(m_compiler, SLJIT_LESS, SLJIT_MEM1(SLJIT_R2),
			offsetof(NativeBlockRunState, registerCapacity), SLJIT_IMM, ir.requiredSlots), replay, m_cache.state());
	if (ir.requiredCaptures != 0) {
		auto* c = m_compiler;
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R2), offsetof(NativeBlockRunState, closure));
		NativeBlockAbi::emitRamMask(c, SLJIT_R2, SLJIT_R2, RAM_RECORD_WORD_MASK);
		NativeBlockAbi::emitRamAddress(c, SLJIT_R2, SLJIT_R2);
		emitClosureCaptureCount(c, SLJIT_R2, SLJIT_R0, SLJIT_R1);
		fault(sljit_emit_cmp(c, SLJIT_LESS | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, ir.requiredCaptures), replay, m_cache.state());
	}
	auto* shortGrant = sljit_emit_cmp(m_compiler, SLJIT_SIG_LESS_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset, SLJIT_IMM,
		0);
	fault(shortGrant, replay, m_cache.state());
	emitLoopImports(ir.loop, replay);
	emitFieldParameters(ir.fieldParams, replay);
	for (const auto type : ir.entryTypes)
		fault(m_cache.guard(type.slot, type.tag, SLJIT_R2), replay, m_cache.state());
	if (ir.entryAlignment) {
		const auto& access = std::get<NativeMemoryAccess>(ir.instructions.front().operation);
		emitPayload(access.address, SLJIT_R2);
		if (access.displacement != 0)
			sljit_emit_op2(m_compiler, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, access.displacement);
		sljit_emit_op2u(m_compiler, SLJIT_AND32 | SLJIT_SET_Z, SLJIT_R2, 0, SLJIT_IMM, ir.entryAlignment);
		fault(sljit_emit_jump(m_compiler, SLJIT_NOT_ZERO), replay, m_cache.state());
	}
	m_cache.transferTo(entry.registers, SLJIT_R2, SLJIT_FR2);
}

void NativeLowering::emitTop(int extent) {
	if (extent == 0)
		return;
	auto* retained = sljit_emit_cmp(m_compiler, SLJIT_SIG_GREATER_EQUAL | SLJIT_32,
		SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::topOffset, SLJIT_IMM, extent);
	sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::topOffset, SLJIT_IMM, extent);
	sljit_set_label(retained, sljit_emit_label(m_compiler));
}
void NativeLowering::emitLeave(NativeBlockExitSite& exit, Charge charge) {
	m_cache.publish();
	emitPublishedLeave(exit, charge);
}

void NativeLowering::emitPublishedLeave(NativeBlockExitSite& exit, Charge charge) {
	ColdTransfer target = exit.activation ? LeaveInline : Leave;
	if (charge == Charge::Pending) {
		// Activation transfers can continue inside the grant. Encode their
		// already known prefix rather than loading it in the shared gate.
		if (!exit.activation && (exit.exit == NativeBlockExit::Call || exit.exit == NativeBlockExit::Return)) {
			emitTop(exit.registerTop);
			sljit_emit_op2(m_compiler, SLJIT_SUB32, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset,
				SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset, SLJIT_IMM, exit.cycles);
		} else if (exit.cycles != 0 || exit.registerTop != 0) {
			target = exit.activation ? PublishInline : Publish;
		}
	}
	sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_IMM, reinterpret_cast<sljit_sw>(&exit));
	m_workspace.coldTransfers[target].push_back(sljit_emit_jump(m_compiler, SLJIT_JUMP));
	m_terminal = true;
}

void NativeLowering::emitExit(NativeBlockExitSite& exit, size_t edge, EdgePosition position, sljit_label** sharedExternal, bool transferred) {
	const auto& block = m_ir[m_current];
	const auto target = block.successors[edge];
	const bool completed = transferred || exit.exit == NativeBlockExit::CompletedCall;
	if (target != m_blocks.size() && (completed || exit.exit == NativeBlockExit::Continue)) {
		const auto& source = m_cache.state();
		const auto& successor = m_ir[target];
		const auto replayId = block.edgeReplay[edge];
		if (!completed) {
			emitTop(exit.registerTop);
			sljit_emit_op2(m_compiler, SLJIT_SUB32 | SLJIT_SET_SIG_LESS_EQUAL, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset,
				SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset, SLJIT_IMM, exit.cycles);
			fault(sljit_emit_jump(m_compiler, SLJIT_SIG_LESS_EQUAL), exit, source, Charge::Paid);
		}
		auto& entry = m_workspace.entries[target];
		if (replayId) {
			auto& replay = m_admissionReplays[*replayId];
			if (block.loop.id != successor.loop.id) emitLoopImports(successor.loop, replay);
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
		// The first incoming edge fixes the live locations, not their values.
		// All later predecessors (and the public entry) parallel-move into them.
		if (!entry.planned) {
			entry.planned = true;
			entry.registers = source;
			// Only the entry contract establishes exact tags. Other live
			// payloads retain their locations without constraining their tags.
			// A public admission loads clean lanes. With a single native
			// predecessor no other path can turn a clean lane into an exit obligation.
			const bool merge = entry.incoming > 1;
			for (auto& binding : entry.registers) {
				if (binding.slot < 0) continue;
				// Liveness includes semantic exits and the pre-folded graph.
				// Neither gives the public entry permission to load a slot.
				if (binding.bank == NativeRegisterCache::Bank::Retained) {
					if (!((unsigned(successor.fieldParams.valuesIn) << NATIVE_LOCAL_VALUE_HOMES) & (1u << binding.slot))) {
						binding = {}; continue;
					}
					const auto f = binding.slot - NATIVE_LOCAL_VALUE_HOMES;
					const bool needsTag = successor.fieldParams.tagsIn & (1u << f);
					binding.tag = successor.fieldParams.types[f];
					if (binding.tagLane && (binding.tag || !needsTag)) { binding = {}; continue; }
					binding.dirty |= merge;
					binding.immediateTagDirty = (merge || binding.immediateTagDirty) && needsTag && !binding.tagLane && binding.tag.has_value();
					continue;
				}
				if (static_cast<u32>(binding.slot) >= successor.requiredSlots || !m_uses.entryReads(target, binding.slot)) {
					binding = {};
					continue;
				}
				const auto type = std::ranges::lower_bound(successor.entryTypes, binding.slot, {}, &NativeSlotType::slot);
				binding.tag = type != successor.entryTypes.end() && type->slot == binding.slot
					? std::optional(type->tag) : std::nullopt;
				binding.dirty |= merge;
				if (binding.tagLane) {
					if (binding.tag) binding = {}; // Entry proof supplies the tag.
				} else binding.immediateTagDirty = (merge || binding.immediateTagDirty) && binding.tag.has_value();
			}
		}
		m_cache.transferTo(entry.registers, SLJIT_R2, SLJIT_FR2, unsigned(successor.fieldParams.valuesIn) << NATIVE_LOCAL_VALUE_HOMES,
			unsigned(successor.fieldParams.tagsIn) << NATIVE_LOCAL_VALUE_HOMES);
		if (position == EdgePosition::Tail && target == m_current + 1) entry.fallthrough = true;
		else m_workspace.branches.push_back({sljit_emit_jump(m_compiler, SLJIT_JUMP), target});
		m_terminal = true;
		return;
	}
	if (exit.exit != NativeBlockExit::Continue || exit.activation || transferred) {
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
	emitTop(exit.registerTop);
	sljit_emit_op2(m_compiler, SLJIT_SUB32 | SLJIT_SET_SIG_GREATER, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset,
		SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::budgetOffset, SLJIT_IMM, exit.cycles);
	// Positive grants can take the patched edge without loading the exit
	// descriptor. An expired grant or withdrawn target enters the same stub.
	auto* jump = sljit_emit_jump(m_compiler, SLJIT_SIG_GREATER | SLJIT_REWRITABLE_JUMP);
	auto* coldEntry = sljit_emit_label(m_compiler);
	sljit_set_label(jump, coldEntry);
	m_workspace.external.push_back({jump, coldEntry, &exit.link});
	emitPublishedLeave(exit, Charge::Paid);
}

} // namespace bmsx
