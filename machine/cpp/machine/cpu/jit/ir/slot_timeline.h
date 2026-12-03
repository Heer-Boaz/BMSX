#pragma once

#include <algorithm>
#include <span>
#include <vector>
#include "common/types.h"

namespace bmsx {

// Each bit is one instruction in an admitted group. An interval needs two
// endpoints, independent of the width of LOADNIL or an open result range.
// Intervals for the same instruction must be disjoint before the sweep.
struct NativeSlotBoundary {
	int slot;
	u64 rows;

	static void seal(std::vector<NativeSlotBoundary>& storage, size_t first) {
		auto events = std::span(storage).subspan(first);
		std::ranges::sort(events, {}, &NativeSlotBoundary::slot);
		size_t read = 0, write = 0;
		u64 active = 0;
		while (read < events.size()) {
			const auto slot = events[read].slot;
			const auto before = active;
			do { active ^= events[read++].rows; } while (read < events.size() && events[read].slot == slot);
			if (active != before) events[write++] = {slot, active};
		}
		storage.resize(first + write);
	}

	static u64 at(std::span<const NativeSlotBoundary> timeline, int slot) {
		const auto after = std::ranges::upper_bound(timeline, slot, {}, &NativeSlotBoundary::slot);
		return after == timeline.begin() ? 0 : (after - 1)->rows;
	}
};

} // namespace bmsx
