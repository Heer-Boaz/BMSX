#pragma once

#include "machine/cpu/jit/ir/value_flow.h"

namespace bmsx {

// The guarded node vector is shared only along the recorded SSA path.
class NativeRecordedHashes {
public:
	void plan(std::span<NativeIrBlock> ir, size_t observedFields);
private:
	static constexpr u16 none = UINT16_MAX;
	struct Block { u16 pred = none, last = none; };
	struct Site { NativeValueId receiver; NativeTableAccess* op; u16 previous, tick, lastUse; };
	std::vector<Block> m_blocks;
	std::vector<Site> m_sites;
};

} // namespace bmsx
