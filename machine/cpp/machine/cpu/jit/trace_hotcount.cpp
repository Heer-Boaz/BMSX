#include "machine/cpu/jit/trace_hotcount.h"
#include "common/hash.h"

#include <algorithm>

namespace bmsx {
namespace {
constexpr u32 PenaltyMin = 72, PenaltyMax = 60000;
}

void NativeTraceHotCounts::penalize(NativeTraceAnchor anchor, Abort reason) {
	auto at = std::ranges::find_if(m_penalties, [&](const Penalty& p) {
		return p.code == anchor.code && p.pc == anchor.pc && p.event == anchor.event;
	});
	u32 value = PenaltyMin;
	if (at != m_penalties.end()) {
		m_random = xorshift32(m_random);
		value = 2u * at->value + (m_random & 15u);
		if (value > PenaltyMax) {
			// Like ILOOP/IFUNCF: stop issuing hot events at this site.
			// Other sites that share its counter remain enabled.
			const u32 index = anchor.code->index(anchor.pc);
			const u8 op = instructionOp(anchor.code->words[index]);
			if (op == dispatchByte(anchor.loop() ? DispatchOp::HotLoop : DispatchOp::HotCall))
				anchor.code->setDispatchOp(index, instructionOp(anchor.code->base[index]));
			return;
		}
	} else {
		at = m_penalties.begin() + m_next;
		m_next = (m_next + 1u) & (m_penalties.size() - 1);
	}
	*at = {anchor.code, anchor.pc, static_cast<u16>(value), reason, anchor.event};
	counter(anchor.counterPc()) = static_cast<u16>(value);
}

bool NativeTraceHotCounts::repeatedlyLeft(const PreparedCode& code, u32 pc) const {
	const auto at = std::ranges::find_if(m_penalties, [&](const Penalty& p) {
		return p.code == &code && p.pc == pc && p.event == NativeTraceEvent::Loop;
	});
	return at != m_penalties.end() && at->value >= 2 * PenaltyMin && (at->reason == Leave || at->reason == Inner);
}

} // namespace bmsx
