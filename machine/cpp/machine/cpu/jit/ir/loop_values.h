#pragma once

#include <span>
#include <vector>
#include "common/types.h"

namespace bmsx {

struct NativeIrBlock;

struct NativeLoopInputs {
	u16 id = 0;
	std::span<const u16> captures{};
};

class NativeLoopValues {
public:
	void plan(std::span<NativeIrBlock> blocks);
private:
	struct Visit { u16 block, low; u8 edge = 0; };
	std::vector<Visit> m_path;
	std::vector<u16> m_number, m_members, m_counts, m_imports;
};

} // namespace bmsx
