#include "machine/cpu/jit/sljit/lowering.h"

#include <algorithm>
#include <bit>

namespace bmsx {

void NativeLowering::planEntries() {
	// The sources group blocks by virtual frame. Emit the inlined body at
	// its callsite: a return to the caller's continuation is not a loop PHI.
	// Keep descriptor/PC indices stable, including separately callable roots.
	u16 rank = 0;
	size_t previous = m_ir.size();
	const auto schedule = [&](auto&& self, size_t index) -> void {
		const auto frame = m_ir[index].frame;
		while (index < m_ir.size() && m_ir[index].frame == frame) {
			auto& e = m_workspace.entries[index];
			if (e.rank != std::numeric_limits<u16>::max()) break;
			e.rank = rank++;
			if (previous != m_ir.size()) m_workspace.entries[previous].next = static_cast<u16>(index);
			previous = index;
			if (std::holds_alternative<NativeInlineEnter>(m_ir[index].instructions.back().operation)
				&& m_ir[index].successors[0] != m_ir.size()) self(self, m_ir[index].successors[0]);
			++index;
		}
	};
	if (m_parentExit) {
		// Side sources are in recording order, including returns into
		// virtual callers that have no CALL instruction on this side.
		for (size_t i = 0; i < m_ir.size(); ++i) {
			m_workspace.entries[i].rank = rank++;
			m_workspace.entries[i].next = static_cast<u16>(i + 1);
		}
		previous = m_ir.size() - 1;
	} else for (size_t i = 0; i < m_ir.size(); ++i)
		if (m_workspace.entries[i].rank == std::numeric_limits<u16>::max()) schedule(schedule, i);
	m_workspace.entries[previous].next = static_cast<u16>(m_ir.size());
	// An emission-order predecessor cannot choose the map of a root or
	// already emitted loop header. Reserve its live locations before emitting
	// any body, using the same CFG proofs as public entry admission.
	for (size_t source = 0; source < m_ir.size(); ++source)
		for (const size_t target : m_ir[source].successors) {
			if (target == m_ir.size()) continue;
			auto& entry = m_workspace.entries[target];
			++entry.incoming;
			if (entry.rank <= m_workspace.entries[source].rank) entry.planned = true;
		}
	for (size_t index = 0; index < m_ir.size(); ++index) {
		auto& entry = m_workspace.entries[index];
		if (!entry.incoming) continue;
		const auto& block = m_ir[index];
		const auto observer = std::ranges::find_if(block.instructions, [](const auto& row) {
			return row.slow || row.replay || nativeOperationFlow(row.operation) != NativeOperationFlow::Linear;
		});
		const size_t prefix = observer - block.instructions.begin();
		if (!prefix && !entry.planned) continue;
		m_uses.beginBlock(entry.planned ? block.instructions : block.instructions.first(prefix), block.fieldParams.valuesOut);
		entry.firstOverwrite = m_workspace.entryOverwrites.size();
		if (prefix) m_uses.entryOverwrites(prefix, m_workspace.entryOverwrites);
		entry.overwriteEnd = m_workspace.entryOverwrites.size();
		if (!entry.planned) continue;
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
		NativeRegisterCache::Registers integers{}, floats{};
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
		for (const auto [slot, tag] : block.entryTypes)
			entry.state.recovery = m_workspace.recipes.bind(entry.state.recovery, NativeSlotRecovery::lane(slot, true),
				{NativeRecoverySource::Immediate, u8(tag)});
		m_uses.forEachEntryRead(index, [&](int guest) {
			if (static_cast<u32>(guest) >= block.requiredSlots) return;
			const auto found = std::ranges::lower_bound(block.entryTypes, guest, {}, &NativeSlotType::slot);
			const auto tag = found != block.entryTypes.end() && found->slot == guest ? std::optional(found->tag) : std::nullopt;
			NativeRegisterCache::Binding binding{.slot = guest, .tag = tag, .dirty = true,
				.nextUse = m_uses.nextRead(0, guest)};
			offer(binding);
		});
		// Live field parameters compete with VM values at a loop header;
		// a spill is not part of its entry contract.
		const auto& fields = block.fieldParams;
		for (unsigned live = fields.valuesIn; live; live &= live - 1) {
			const auto f = std::countr_zero(live);
			const int home = NATIVE_LOCAL_VALUE_HOMES + f;
			const auto tag = fields.types[f];
			NativeRegisterCache::Binding binding{.slot = home, .tag = tag, .dirty = true,
				.homeTagDirty = tag.has_value() && bool(fields.tagsIn & (1u << f)), .nextUse = m_uses.nextRetainedRead(0, home),
				.bank = NativeRegisterCache::Bank::Retained};
			offer(binding);
		}
		for (size_t slot = 0; slot < integerCount; ++slot) entry.state.registers[locations[slot]] = integers[slot];
		for (size_t slot = 0; slot < floatCount; ++slot) entry.state.registers[words + slot] = floats[slot];
		// A dynamic value needs a tag lane only when spare word registers can
		// retain it without displacing another live payload.
		size_t location = integerCount;
		for (size_t slot = 0; slot < integerCount && location < wordCount; ++slot) {
			const auto& payload = integers[slot];
			if (payload.tag || (payload.bank == NativeRegisterCache::Bank::Retained
				&& !(fields.tagsIn & (1u << (payload.slot - NATIVE_LOCAL_VALUE_HOMES))))) continue;
			auto tag = payload;
			tag.tagLane = true;
			entry.state.registers[locations[location++]] = tag;
		}
	}
}

} // namespace bmsx
