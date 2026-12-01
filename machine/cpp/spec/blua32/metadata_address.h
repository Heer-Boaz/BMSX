#pragma once

#include "spec/blua32/execution_domain.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx {
// Immutable image words are mapped addresses; live metadata identities also name their socket.
constexpr uint32_t bindBlua32MetadataAddress(uint32_t address, ExecutionDomainId domain) {
	return address < CART_ROM_BASE ? address : address | CART_READ_QUALIFIER | (domain == 1 ? 0x80000000u : 0u);
}
} // namespace bmsx
