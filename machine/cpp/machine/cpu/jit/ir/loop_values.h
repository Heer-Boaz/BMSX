#pragma once

#include <span>
#include <vector>
#include "machine/cpu/jit/compilation_input.h"

namespace bmsx {

struct NativeIrBlock;

struct NativeLoopField {
	StringId key;
	u32 predictionPc;
	i32 seed;
	u8 receiver;
	bool readOnly = true;
};

struct NativeLoopInputs {
	u16 id = 0;
	std::span<const u16> captures{};
	std::span<const NativeLoopField> fields{};
};

class NativeLoopValues {
public:
	void plan(std::span<NativeIrBlock> blocks);
	void bindFields(std::span<NativeIrBlock> blocks, std::span<const NativeImageConstant> constants, size_t fixedReads);
private:
	struct Visit { u16 block, low; u8 edge = 0; };
	std::vector<Visit> m_path;
	std::vector<u16> m_number, m_members, m_counts, m_imports, m_loopMembers;
	std::vector<NativeLoopField> m_fields;
};

} // namespace bmsx
