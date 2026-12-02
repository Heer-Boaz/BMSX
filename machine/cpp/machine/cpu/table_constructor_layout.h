#pragma once

#include <array>
#include "common/primitives.h"

namespace bmsx {

// Fixed-key facts for a fresh record with at most eight distinct string keys.
// The full placement is prepared once. Nil-valued constructions use the
// cached homes directly against their own backing, without a layout cache.
// Nodes name source field ordinals, not guest pointers or Values.
inline constexpr u32 TABLE_RECORD_FIELDS_MAX = 8u;
struct TableConstructorLayout {
	struct Node {
		i8 field = -1;
		i8 next = -1;
	};
	std::array<Node, TABLE_RECORD_FIELDS_MAX> nodes;
	std::array<u8, TABLE_RECORD_FIELDS_MAX> homes{};
	i8 free = -1;
};

} // namespace bmsx
