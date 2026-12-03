#pragma once

#include <compare>
#include "machine/cpu/jit/ir/region_fields.h"
#include "machine/cpu/jit/ir/operations.h"
#include "machine/cpu/jit/ir/slot_timeline.h"

namespace bmsx {

struct NativeImageConstant;
struct NativeInstruction;
struct NativeIrBlock;

// Region-wide SSA name. Parameters precede statements so a block's incoming
// facts and new results can normally be appended in definition order. A pool
// selector names the bits *at the read*, not the contents of a mutable bank.
struct NativeValueId {
	static constexpr u16 Definition = 0x4000, Open = 0x8000, Capture = 0xc000;
	u16 site = 0;
	NativeValueRef lane = 0;
	auto operator<=>(const NativeValueId&) const = default;
	bool defined() const { return site >= Definition && site < Open; }
	bool open() const { return site >= Open && site < Capture; }
	u16 instruction() const { return site - Definition; }
};

struct NativeRowValues {
	std::array<NativeValueId, 3> inputs{};
	NativeValueId result{};
};

// Block parameters are implicit: (block, slot) denotes the public input;
// on a private edge its argument is predecessor.before(end, slot). This
// includes backedges, without materializing even one slot per transit block.
// At a parameter site negative lanes denote incoming fields, not pool selectors.
struct NativeBlockValues {
	std::span<const NativeRowValues> rows{};
	std::span<const NativeSlotBoundary> writes{};
	u16 parameterSite = 0, firstRow = 0;

	NativeValueId parameter(NativeValueRef lane) const { return {parameterSite, lane}; }
	NativeValueId before(std::span<const NativeInstruction> instructions, size_t row, NativeSlot slot) const;
};

class NativeRegionValues {
public:
	void build(std::span<NativeIrBlock> blocks, size_t instructionCount, std::span<const NativeImageConstant> constants = {}, size_t fieldSites = 0);
private:
	NativeRegionFields m_fields;
	std::vector<NativeRowValues> m_rows;
	std::vector<NativeSlotBoundary> m_writes;
};

} // namespace bmsx
