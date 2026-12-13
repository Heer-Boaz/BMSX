#pragma once

#include "machine/cpu/values/value.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx {

inline constexpr bool isRamStringId(StringId id) { return id >= RAM_BASE && id < CART_ROM_BASE; }
} // namespace bmsx
