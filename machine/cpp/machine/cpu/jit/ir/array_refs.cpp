#include "machine/cpu/jit/ir/region.h"

#include <bit>
#include <tuple>

namespace bmsx {

void NativeArrayLayouts::plan(std::span<NativeIrBlock> blocks, std::span<const NativeInstruction> rows, size_t indexed) {
	m_sites.clear();
	m_ranges.clear();
	m_sites.reserve(indexed);
	const auto header = std::ranges::find(blocks, true, &NativeIrBlock::peeledLoopHeader);
	const size_t head = header - blocks.begin();
	// A use before a structural kill in the body must not consume the old
	// pre-roll FLOAD again after that kill on the next lap (lj_opt_fwd_tptr).
	bool loopKill = false, loopCellStore = false;
	for (const auto& b : blocks.subspan(head)) {
		for (const auto& i : b.instructions) {
			const auto effect = nativeHeapEffect(i);
			loopCellStore |= effect == NativeHeapEffect::ClosedCellStore;
			loopKill |= effect == NativeHeapEffect::Boundary;
		}
		if (loopKill) break;
	}
	unsigned occupied = (1u << NATIVE_OWN_FIELD_TEMPORARIES) - 1;
	size_t entry = 0;
	u16 epoch = 0, cellVersion = 0;
	for (size_t b = 0; b < blocks.size(); ++b) {
		const auto& block = blocks[b];
		occupied |= block.tableRefsIn() | block.tableRefsOut();
		if (b && (block.entry != NativeIrBlock::Local || (!block.peeledLoopHeader && block.incoming != 1)
			|| std::ranges::find(blocks[b - 1].successors, b) == blocks[b - 1].successors.end())) {
			entry = b;
			epoch = cellVersion = block.values.firstRow;
		}
		if (b == head) {
			if (loopKill) epoch = block.values.firstRow;
			if (loopKill || loopCellStore) cellVersion = block.values.firstRow;
		}
		for (u16 r = 0; r < block.instructions.size(); ++r) {
			const auto& op = block.instructions[r].operation;
			if (const auto* ref = std::get_if<NativeReferencedSlot>(&op); ref && ref->home) occupied |= 1u << *ref->home;
			const auto effect = nativeHeapEffect(block.instructions[r]);
			if (effect == NativeHeapEffect::ClosedCellStore || effect == NativeHeapEffect::Boundary) {
				cellVersion = block.values.firstRow + r + 1;
				if (effect == NativeHeapEffect::Boundary) epoch = cellVersion;
				continue;
			}
			const auto* a = std::get_if<NativeTableAccess>(&op);
			if (a && a->fieldNode) occupied |= 1u << a->fieldNode->home;
			if (!a || (a->keyKind != NativeTableKey::Integer
				&& !(a->keyKind == NativeTableKey::Value && (a->indexType == NativeTableIndexType::Integer
				|| a->indexType == NativeTableIndexType::GuardInteger)))) continue;

			const size_t stop = b < head ? entry : std::max(entry, head);
			auto id = nativeTraceOrigin(blocks, b, stop, block.values.rows[r].inputs[0]);
			if (stop == head && id.site == header->values.parameterSite) {
				const auto rhs = blocks.back().outgoingValue(id.lane);
				// Only a trivial PHI has the same receiver on *every* lap.
				if (rhs && nativeTraceOrigin(blocks, blocks.size() - 1, head, *rhs) == id)
					id = nativeTraceOrigin(blocks, head, entry, id);
			}
			if (id.open() || id.lane < 0) continue;
			u32 cell = 0;
			if (id.defined() && id.instruction() >= cellVersion) {
				if (const auto* up = std::get_if<NativeUpvalueAccess>(&rows[id.instruction()].operation);
					up && up->closedCell && up->access == NativeAccess::Read) {
					// UREFO + ULOAD from a guarded, closed cell. SETUP kills
					// this value proof, not the layout of an unchanged receiver.
					cell = up->closedCell;
					id = {cellVersion, 0};
				}
			}
			m_sites.push_back({cell, id, epoch, static_cast<u16>(b), r});
		}
	}
	const auto key = [](const Site& s) { return std::tie(s.epoch, s.cell, s.value); };
	const auto pos = [](const Site& s) { return std::tie(s.block, s.row); };
	std::ranges::sort(m_sites, [&](const Site& a, const Site& b) {
		return key(a) == key(b) ? pos(a) < pos(b) : key(a) < key(b);
	});
	for (u16 first = 0, end; first < m_sites.size(); first = end) {
		for (end = first + 1; end < m_sites.size() && key(m_sites[end]) == key(m_sites[first]); ++end) {}
		if (end > first + 1) m_ranges.push_back({first, end});
	}
	std::ranges::sort(m_ranges, [&](const Range& a, const Range& b) { return pos(m_sites[a.first]) < pos(m_sites[b.first]); });
	std::array<size_t, NATIVE_TABLE_REF_HOMES> freeAt{};
	for (const auto range : m_ranges) {
		const auto& def = m_sites[range.first];
		const auto& use = m_sites[range.end - 1];
		const size_t start = blocks[def.block].values.firstRow + def.row;
		unsigned available = ((1u << NATIVE_TABLE_REF_HOMES) - 1) & ~occupied;
		unsigned pair = 0;
		while (available && std::popcount(pair) < 2) {
			const auto home = std::countr_zero(available);
			if (freeAt[home] <= start) pair |= 1u << home;
			available &= available - 1;
		}
		if (std::popcount(pair) != 2) continue; // Rematerialize rather than grow the linked native frame.
		const u8 size = std::countr_zero(pair), vector = std::bit_width(pair) - 1;
		const bool carried = def.block < head && use.block >= head;
		freeAt[size] = freeAt[vector] = carried ? rows.size() : blocks[use.block].values.firstRow + use.row + 1;
		for (size_t s = range.first; s < range.end; ++s) {
			const auto& at = m_sites[s];
			std::get<NativeTableAccess>(blocks[at.block].instructions[at.row].operation).arrayLayout = {size, vector, s != range.first, carried};
		}
		const size_t last = carried ? blocks.size() - 1 : use.block;
		for (size_t b = def.block; b < last; ++b) {
			blocks[b].arrayRefsOut |= pair;
			blocks[b + 1].arrayRefsIn |= pair;
		}
		if (carried) blocks.back().arrayRefsOut |= pair;
	}
}

} // namespace bmsx
