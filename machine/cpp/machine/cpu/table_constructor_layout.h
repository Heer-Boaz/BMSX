#pragma once

#include <array>
#include "common/primitives.h"

namespace bmsx {

// Fixed hash chains for a fresh record with at most eight distinct string
// keys. Every home is reserved before collisions are placed. Nil-valued
// fields can then be omitted without planning another layout or relocating
// live entries. Nodes name source field ordinals, not guest pointers or Values.
inline constexpr u32 TABLE_RECORD_FIELDS_MAX = 8u;
struct TableConstructorLayout {
	struct Node {
		i8 field = -1;
		i8 next = -1;
	};
	std::array<Node, TABLE_RECORD_FIELDS_MAX> nodes;
	u8 homes = 0;
};

} // namespace bmsx
