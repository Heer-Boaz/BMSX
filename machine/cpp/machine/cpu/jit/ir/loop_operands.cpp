#include "machine/cpu/jit/ir/liveness.h"
#include "machine/cpu/jit/ir/region.h"

namespace bmsx {

// IR_PHI distinguishes LHS == RHS (invariant) from an actual recurrence.
// Substitute the recorded lap's sparse block parameters once, in source
// order. Reads of a copied name mark its *original* input. The assembler
// can then allocate PHIs first and the other inputs in reverse use order.
void NativeRegisterUses::analyzeLoop(std::span<const NativeIrBlock> lap) {
	m_loopEnd = lap.back().values.firstRow + lap.back().instructions.size();
	m_loopLanes.resize(loopGuests + m_entryRegisters.size());
	for (int i = 0; i < static_cast<int>(m_loopLanes.size()); ++i)
		m_loopLanes[i] = {i, i, 0, 0};
	for (const auto& b : lap) {
		const auto site = b.values.parameterSite;
		const auto input = [&](int index) {
			const auto& l = m_loopLanes[index];
			return l.site == site ? l.incoming : l.origin;
		};
		const auto origin = [&](NativeValueId id) -> LoopName {
			if (id.site != site) {
				if (id.defined() && id.lane >= 0) return Producer{id.instruction(), static_cast<u16>(id.lane)};
				return {};
			}
			if (id.lane < 0) return input(-1 - id.lane);
			const auto at = std::ranges::lower_bound(m_entryRegisters, id.lane);
			// An SSA copy may name a slot eliminated from all machine uses.
			if (at == m_entryRegisters.end() || *at != id.lane) return {};
			return input(loopGuests + (at - m_entryRegisters.begin()));
		};
		const auto define = [&](int index, LoopName rhs) {
			auto& l = m_loopLanes[index];
			if (l.site != site) { l.incoming = l.origin; l.site = site; }
			l.origin = rhs;
		};
		for (size_t r = 0; r < b.instructions.size(); ++r) {
			const auto& row = b.instructions[r];
			const u16 pos = b.values.firstRow + r + 1;
			for (const auto id : b.values.rows[r].inputs) {
				const auto name = origin(id);
				if (const auto* ref = std::get_if<int>(&name)) m_loopLanes[*ref].lastRead = pos;
			}
			if (const auto* op = std::get_if<NativeTableAccess>(&row.operation)) {
				const auto ref = [&](int home, bool use) {
					const int index = NATIVE_REGION_FIELD_HOMES + home - NATIVE_OWN_FIELD_TEMPORARIES;
					if (!use) define(index, Producer{static_cast<u16>(pos - 1), static_cast<u16>(home)});
					else if (std::holds_alternative<int>(m_loopLanes[index].origin)) m_loopLanes[index].lastRead = pos;
				};
				if (op->fieldNode) ref(op->fieldNode->home, op->fieldNode->input);
				if (op->arrayLayout) {
					ref(op->arrayLayout->size, op->arrayLayout->input);
					ref(op->arrayLayout->vector, op->arrayLayout->input);
				}
			}
		}
		// Commit only written ranges. A transit block needs no per-slot work.
		const auto writes = b.values.writes;
		for (size_t n = 1; n < writes.size(); ++n) {
			if (!writes[n - 1].rows) continue;
			for (auto at = std::ranges::lower_bound(m_entryRegisters, writes[n - 1].slot);
				at != m_entryRegisters.end() && *at < writes[n].slot; ++at) {
				define(loopGuests + (at - m_entryRegisters.begin()),
					origin(b.values.before(b.instructions, b.instructions.size(), *at)));
			}
		}
		for (unsigned live = b.fieldParams.valuesOut; live; live &= live - 1) {
			const auto f = std::countr_zero(live);
			define(f, origin(b.fieldParams.arguments[f]));
		}
		// Dead physical temporaries and the old frame tail are not input
		// names of the successor. Live copies retain their own origin.
		const auto drop = [&](int first, int end) {
			if (first >= end) return;
			for (auto at = std::ranges::lower_bound(m_entryRegisters, first);
				at != m_entryRegisters.end() && *at < end; ++at)
				m_loopLanes[loopGuests + (at - m_entryRegisters.begin())].origin = {};
		};
		const int limit = nativeFrameSlotLimit(b.instructions.back().operation);
		drop(b.deadAfter.first, std::min(int(b.deadAfter.end), limit));
		drop(limit, std::numeric_limits<int>::max());
	}
}

NativeRegisterUses::LoopUse NativeRegisterUses::loopUse(int index) const {
	const auto& l = m_loopLanes[index];
	const auto* input = std::get_if<int>(&l.origin);
	const auto* rhs = std::get_if<Producer>(&l.origin);
	return {!input || *input != index, l.lastRead ? m_loopEnd - l.lastRead : std::numeric_limits<int>::max(),
		rhs ? std::optional{*rhs} : std::nullopt};
}

NativeRegisterUses::LoopUse NativeRegisterUses::loopGuest(int guest) const {
	return loopUse(loopGuests + (std::ranges::lower_bound(m_entryRegisters, guest) - m_entryRegisters.begin()));
}

NativeRegisterUses::LoopUse NativeRegisterUses::loopField(unsigned field) const {
	return loopUse(field);
}

NativeRegisterUses::LoopUse NativeRegisterUses::loopRef(unsigned home) const {
	return loopUse(NATIVE_REGION_FIELD_HOMES + home - NATIVE_OWN_FIELD_TEMPORARIES);
}

} // namespace bmsx
