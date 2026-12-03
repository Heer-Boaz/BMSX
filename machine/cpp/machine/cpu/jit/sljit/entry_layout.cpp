#include "machine/cpu/jit/sljit/lowering.h"

#include <algorithm>
#include <bit>

namespace bmsx {

void NativeLowering::planEntries() {
	// An emission-order predecessor cannot choose the map of a root or
	// already emitted loop header. Reserve its live locations before emitting
	// any body, using the same CFG proofs as public entry admission.
	for (size_t source = 0; source < m_ir.size(); ++source)
		for (const size_t target : m_ir[source].successors) {
			if (target == m_ir.size()) continue;
			auto& entry = m_workspace.entries[target];
			if (target <= source) entry.planned = true;
		}
	for (size_t index = 0; index < m_ir.size(); ++index) {
		auto& entry = m_workspace.entries[index];
		const auto& block = m_ir[index];
		if (!block.incoming) continue;
		const auto observer = std::ranges::find_if(block.instructions, [](const auto& row) {
			return row.slow || row.replay || nativeOperationFlow(row.operation) != NativeOperationFlow::Linear;
		});
		const size_t prefix = observer - block.instructions.begin();
		if (!prefix && !entry.planned) continue;
		m_uses.beginBlock(block, entry.planned ? block.instructions.size() : prefix);
		entry.firstOverwrite = m_workspace.entryOverwrites.size();
		if (prefix) m_uses.entryOverwrites(prefix, m_workspace.entryOverwrites);
		entry.overwriteEnd = m_workspace.entryOverwrites.size();
		if (!entry.planned) continue;
		planWordConstraints(block, m_constraints, edgeWordUses(block), m_constants, m_bindings.historyWriteWatches);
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
		// asm_phi reserves the true recurrences first; the reverse assembly
		// walk then requests invariant operands at their actual uses.
		if (block.peeledLoopHeader) m_uses.analyzeLoop(m_ir.subspan(index));
		struct Candidate { NativeRegisterCache::Binding binding; bool phi; };
		std::array<Candidate, NativeRegisterCache::capacity> integers{}, floats{};
		size_t integerCount = 0, floatCount = 0;
		const auto offer = [&](NativeRegisterCache::Binding binding, NativeRegisterUses::LoopUse use) {
			const bool fp = binding.tag == ValueTag::Float;
			auto& bank = fp ? floats : integers;
			auto& count = fp ? floatCount : integerCount;
			const auto capacity = fp ? NativeBlockAbi::floatCount : wordCount;
			const auto earlier = [](const Candidate& a, const Candidate& b) {
				if (a.phi != b.phi) return a.phi;
				const auto& left = a.binding;
				const auto& right = b.binding;
				if (left.nextUse != right.nextUse) return left.nextUse < right.nextUse;
				if (left.tag.has_value() != right.tag.has_value()) return left.tag.has_value();
				return left.slot < right.slot;
			};
			binding.nextUse = use.distance;
			const Candidate candidate{binding, use.phi};
			size_t at = 0;
			while (at < count && !earlier(candidate, bank[at])) ++at;
			if (at == capacity) return;
			if (count < capacity) ++count;
			for (size_t move = count - 1; move > at; --move) bank[move] = bank[move - 1];
			bank[at] = candidate;
		};
		for (const auto [slot, tag] : block.entryTypes)
			entry.state.recovery = m_workspace.recipes.bind(entry.state.recovery, NativeSlotRecovery::lane(slot, true),
				{NativeRecoverySource::Immediate, u8(tag)});
		m_uses.forEachEntryRead(index, [&](int guest) {
			if (static_cast<u32>(guest) >= block.requiredSlots) return;
			const auto found = std::ranges::lower_bound(block.entryTypes, guest, {}, &NativeSlotType::slot);
			const auto tag = found != block.entryTypes.end() && found->slot == guest ? std::optional(found->tag) : std::nullopt;
			offer({.slot = guest, .tag = tag, .dirty = true}, block.peeledLoopHeader ? m_uses.loopGuest(guest)
				: NativeRegisterUses::LoopUse{false, m_uses.nextRead(0, guest)});
		});
		// Live field parameters compete with VM values at a loop header;
		// a spill is not part of its entry contract.
		const auto& fields = block.fieldParams;
		for (unsigned live = fields.valuesIn; live; live &= live - 1) {
			const auto f = std::countr_zero(live);
			const int home = NATIVE_LOCAL_VALUE_HOMES + f;
			const auto tag = fields.types[f];
			offer({.slot = home, .tag = tag, .dirty = true,
				.homeTagDirty = tag.has_value() && bool(fields.tagsIn & (1u << f)), .bank = NativeRegisterCache::Bank::Retained},
				block.peeledLoopHeader ? m_uses.loopField(f, false) : NativeRegisterUses::LoopUse{false, m_uses.nextRetainedRead(0, home)});
		}
		for (unsigned live = fields.nodesIn; live; live &= live - 1) {
			const auto f = std::countr_zero(live);
			const int home = NATIVE_OWN_FIELD_TEMPORARIES + f;
			offer({.slot = home, .tag = {}, .dirty = true, .bank = NativeRegisterCache::Bank::FieldNode},
				block.peeledLoopHeader ? m_uses.loopField(f, true) : NativeRegisterUses::LoopUse{false, m_uses.nextNodeRead(0, home)});
		}
		for (size_t slot = 0; slot < integerCount; ++slot) entry.state.registers[locations[slot]] = integers[slot].binding;
		for (size_t slot = 0; slot < floatCount; ++slot) entry.state.registers[words + slot] = floats[slot].binding;
		// A dynamic value needs a tag lane only when spare word registers can
		// retain it without displacing another live payload.
		size_t location = integerCount;
		for (size_t slot = 0; slot < integerCount && location < wordCount; ++slot) {
			const auto& payload = integers[slot].binding;
			if (payload.bank == NativeRegisterCache::Bank::FieldNode || payload.tag || (payload.bank == NativeRegisterCache::Bank::Retained
				&& !(fields.tagsIn & (1u << (payload.slot - NATIVE_LOCAL_VALUE_HOMES))))) continue;
			auto tag = payload;
			tag.tagLane = true;
			entry.state.registers[locations[location++]] = tag;
		}
	}
}

} // namespace bmsx
