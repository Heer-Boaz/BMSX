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

// Side-entry SSA names proved by the parent snapshot. Sharing only the
// payload or only the tag is not proof of the same Lua value.
struct NativeInheritedValue {
	NativeSlot slot, canonical;
	std::optional<ValueTag> tag;
	std::optional<u32> literal;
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
	std::span<NativeRowValues> rows{};
	std::span<const NativeSlotBoundary> writes{};
	u16 parameterSite = 0, firstRow = 0;

	std::span<const NativeInheritedValue> inherited{};
	const NativeInheritedValue* parentValue(NativeValueRef lane) const {
		if (inherited.empty() || lane < 0) return nullptr;
		const auto at = std::ranges::lower_bound(inherited, lane, {}, &NativeInheritedValue::slot);
		return at != inherited.end() && at->slot == lane ? &*at : nullptr;
	}
	NativeValueId parameter(NativeValueRef lane) const {
		const auto* parent = parentValue(lane);
		return {parameterSite, parent ? static_cast<NativeValueRef>(parent->canonical) : lane};
	}
	std::optional<Value> literal(std::span<const NativeInstruction> regionRows, NativeValueId value) const;
	NativeValueId before(std::span<const NativeInstruction> instructions, size_t row, NativeSlot slot) const;
};

// Substitute actual arguments through the known, single-predecessor portion
// of a recorded path. The caller supplies its entry or unsubstituted loop PHI.
NativeValueId nativeTraceOrigin(std::span<const NativeIrBlock>, size_t block, size_t entry, NativeValueId);

// Sparse use chains for NEWREF results on the recorded path. A reference is
// the address of a TValue, not the contents and not a table/node shape.
class NativeReferenceValues {
public:
	static void eliminateStores(NativeIrBlock&);
	void forward(std::span<NativeIrBlock>, std::span<const NativeInstruction>,
		std::span<NativeNewReference>, std::span<const NativeImageConstant>);
private:
	struct Key {
		std::optional<Value> literal;
		NativeValueId value;
	};
	struct Fact {
		NativeReferenceId ref;
		NativeValueId receiver, stored;
		Key key;
		NativeValueRef source;
		bool valueKnown, present;
	};
	struct Use { u16 block, row; NativeReferenceId ref; bool wasNonNil; };
	struct Interval { u16 block, row, lastBlock, lastRow; std::optional<u8> home; };
	std::vector<Fact> m_live;
	struct StoreKey { NativeValueId receiver; std::optional<Value> key; };
	std::vector<StoreKey> m_stores;
	std::vector<Use> m_uses;
	std::vector<Interval> m_ranges;
};

class NativeRegionValues {
public:
	void build(std::span<NativeIrBlock> blocks, std::span<const NativeInstruction> instructions, std::span<NativeNewReference> refs = {}, std::span<const NativeImageConstant> constants = {}, size_t fieldSites = 0, std::span<const NativeInheritedValue> inherited = {}, bool peeled = false, StringId indexKey = 0);
private:
	NativeRegionFields m_fields;
	NativeReferenceValues m_referenceValues;
	std::vector<NativeRowValues> m_rows;
	std::vector<NativeSlotBoundary> m_writes;
};

} // namespace bmsx
