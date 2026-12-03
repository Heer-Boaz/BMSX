#include "machine/cpu/jit/trace_hotcount.h"
#include "common/hash.h"

#include <algorithm>

namespace bmsx {
namespace {
constexpr u32 PenaltyMin = 72, PenaltyMax = 60000;
}

void NativeTraceHotCounts::penalize(NativeTraceAnchor anchor, Abort reason) {
	auto at = std::ranges::find_if(m_penalties, [&](const Penalty& p) {
		return p.site == anchor.site && p.event == anchor.event;
	});
	u32 value = PenaltyMin;
	if (at != m_penalties.end()) {
		m_random = xorshift32(m_random);
		value = 2u * at->value + (m_random & 15u);
		if (value > PenaltyMax) {
			// Like ILOOP/IFUNCF: stop issuing hot events at this site.
			// Other sites that share its counter remain enabled.
			auto& dispatch = anchor.site->dispatchOp;
			if (dispatch == u8(DecodedDispatchOp::NativeHotCallLoop))
				dispatch = u8(anchor.loop() ? DecodedDispatchOp::NativeHotCall : DecodedDispatchOp::NativeHotLoop);
			else if (nativeTraceDispatch(dispatch)) dispatch = u8(DecodedDispatchOp::NativeNoTrace);
			return;
		}
	} else {
		at = m_penalties.begin() + m_next;
		m_next = (m_next + 1u) & (m_penalties.size() - 1);
	}
	*at = {anchor.site, static_cast<u16>(value), reason, anchor.event};
	counter(anchor.counterPc()) = static_cast<u16>(value);
}

bool NativeTraceHotCounts::repeatedlyLeft(const DecodedInstruction& site) const {
	const auto at = std::ranges::find_if(m_penalties, [&](const Penalty& p) {
		return p.site == &site && p.event == NativeTraceEvent::Loop;
	});
	return at != m_penalties.end() && at->value >= 2 * PenaltyMin && (at->reason == Leave || at->reason == Inner);
}

} // namespace bmsx
