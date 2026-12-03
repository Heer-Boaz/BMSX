#include "machine/cpu/jit/sljit/parent_snapshot.h"
#include "machine/cpu/jit/sljit/snapshot.h"

#include <tuple>

namespace bmsx {

void NativeParentSnapshot::replay(const NativeTraceSnapshot& parent, NativeSlotRecovery& recipes) {
	using Source = NativeRecoverySource;
	state = {};
	values.clear();
	names.clear();
	using Map = NativeSnapshotMap;
	if (parent.registerHints) Map::registers(parent.registerHints, [&](u32 lane, u32 reg, std::optional<ValueTag> tag) {
		auto& b = state.registers[reg];
		b.slot = lane >> 1; b.tagLane = lane & 1; b.tag = tag;
		names.push_back({{}, {}, static_cast<u16>(b.slot)});
	});
	if (parent.map) Map::each(parent.map, [&](u32 lane, Map::Location from, u32 bits) {
		const int guest = lane >> 1;
		const bool tag = lane & 1;
		names.push_back({{}, {}, static_cast<u16>(guest)});
		Source recipe;
		if (from == Map::Immediate) recipe = {Source::Immediate, bits};
		else if (from == Map::Guest) {
			recipe = {Source::Guest, bits};
			names.push_back({{}, {}, static_cast<u16>(bits)});
		} else if (bits < NativeRegisterCache::capacity * sizeof(u32)) {
			// This offset names the register saved by the cold stub. On the
			// direct edge those bits are still in the register, NOT on stack.
			auto& b = state.registers[bits / sizeof(u32)];
			if (b.slot < 0) {
				// A parent's private temporary is now the SSA value of its
				// first surviving slot. Other slot names share that definition.
				for (auto& clean : state.registers) if (clean.slot == guest && clean.tagLane == tag) clean = {};
				b.slot = guest; b.tagLane = tag;
			}
			if (b.slot == guest) b.dirty = true;
			else recipe = {Source::Guest, u32(b.slot)};
		} else if (bits >= NativeBlockAbi::forwardedWords && bits < NativeBlockAbi::forwardedTags + NATIVE_FORWARDED_VALUE_HOMES) {
			recipe = {Source::Retained, tag ? bits - NativeBlockAbi::forwardedTags :
				(bits - NativeBlockAbi::forwardedWords) / u32(sizeof(u32))};
		} else recipe = {Source::Frame, bits};
		if (recipe.kind) state.recovery = recipes.bind(state.recovery, lane, recipe);
	});
	// snap_dedup: name equal raw word/tag pairs once. In particular,
	// sharing word bits alone does not identify a table in BLua's split ABI.
	std::ranges::sort(names, {}, &Name::slot);
	names.erase(std::ranges::unique(names, {}, &Name::slot).begin(), names.end());
	for (auto& name : names) {
		const auto lane = [&](bool tag) {
			auto ref = recipes.get(state.recovery, NativeSlotRecovery::lane(name.slot, tag));
			if (!ref.kind) ref = {Source::Guest, name.slot};
			if (tag && ref.kind == Source::Guest) {
				for (const auto& r : state.registers)
					if (r.slot == int(ref.value) && !r.tagLane && r.tag) return Source{Source::Immediate, u8(*r.tag)};
			}
			return ref;
		};
		name.word = lane(false); name.tag = lane(true);
	}
	std::ranges::sort(names, {}, [](const Name& n) { return std::tuple{n.word, n.tag, n.slot}; });
	values.reserve(names.size());
	for (size_t i = 0, first = 0; i < names.size(); ++i) {
		const auto& n = names[i];
		if (n.word != names[first].word || n.tag != names[first].tag) first = i;
		values.push_back({n.slot, names[first].slot,
			n.tag.kind == Source::Immediate ? std::optional(ValueTag(n.tag.value)) : std::nullopt,
			n.word.kind == Source::Immediate ? std::optional(n.word.value) : std::nullopt});
	}
	std::ranges::sort(values, {}, &NativeInheritedValue::slot);
}

} // namespace bmsx
