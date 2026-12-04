#pragma once

#include "machine/cpu/jit/ir/value_flow.h"

namespace bmsx {

// Sparse use chains for FLOAD tab.asize/array along the recorded path.
// No table shape, capacity or backing address is frozen at recording time.
class NativeArrayLayouts {
public:
	void plan(std::span<NativeIrBlock>, std::span<const NativeInstruction>, size_t indexed);
private:
	struct Site {
		u32 cell;
		NativeValueId value;
		u16 epoch, block, row;
	};
	struct Range { u16 first, end; };
	std::vector<Site> m_sites;
	std::vector<Range> m_ranges;
};

} // namespace bmsx
