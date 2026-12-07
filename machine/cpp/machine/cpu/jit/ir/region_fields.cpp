#include "machine/cpu/jit/ir/region.h"
#include <bit>
#include <tuple>

namespace bmsx {
namespace {
constexpr unsigned width = NATIVE_REGION_FIELD_HOMES;
static_assert(2 * NATIVE_IR_MAX_INSTRUCTIONS <= std::numeric_limits<u16>::max());
static_assert(width * 2 == 8); // Low bits are values, high bits are own-node pointers.
constexpr u8 both(unsigned bits) { return static_cast<u8>(bits | (bits << width)); }

}

// Prove that two parameters denote the same table on every incoming edge.
// A public entry may supply unrelated slots. Private branch joins (including
// backedges) substitute the actual arguments; a cycle is not a new origin.
// Bound a query to one pair per block, independently of virtual slot numbers.
bool NativeRegionFields::sameReceiver(std::span<const NativeIrBlock> blocks, u16 block, NativeValueId a, NativeValueId b) {
	if (a.open() || b.open()) return false;
	if (a == b) return true;
	const auto& origin = blocks[block];
	if (origin.entry != NativeIrBlock::Local || a.site != origin.values.parameterSite || b.site != origin.values.parameterSite) return false;
	m_pairs.clear();
	m_visited.resize(blocks.size());
	++m_serial;
	const auto compare = [&](u16 i, NativeValueId x, NativeValueId y) {
		if (x.open() || y.open()) return false;
		if (x == y) return true;
		const auto& ir = blocks[i];
		if (ir.entry != NativeIrBlock::Local || x.site != ir.values.parameterSite || y.site != ir.values.parameterSite) return false;
		const auto [minLane, maxLane] = std::minmax(x.lane, y.lane);
		const auto left = static_cast<i16>(minLane), right = static_cast<i16>(maxLane);
		auto& seen = m_visited[i];
		if (seen.serial == m_serial) return left == seen.left && right == seen.right;
		seen = {m_serial, left, right};
		m_pairs.push_back({i, left, right});
		return true;
	};
	if (!compare(block, a, b)) return false;
	while (!m_pairs.empty()) {
		const auto [i, left, right] = m_pairs.back();
		m_pairs.pop_back();
		for (u16 edge = m_blocks[i].firstPred; edge; edge = m_predNext[edge - 1]) {
			const auto pred = static_cast<u16>((edge - 1) / 2);
			const auto& ir = blocks[pred];
			const auto& op = ir.instructions.back().operation;
			if (std::max(left, right) >= nativeFrameSlotLimit(op) || nativeHeapEffect(ir.instructions.back()) == NativeHeapEffect::Boundary)
				return false;
			const auto before = [&](i16 slot) { return ir.values.before(ir.instructions, ir.instructions.size(), slot); };
			if (!compare(pred, before(left), before(right))) return false;
		}
	}
	return true;
}

void NativeRegionFields::plan(std::span<NativeIrBlock> blocks, std::span<const NativeImageConstant> constants, size_t fieldSites, bool peeled, StringId indexKey) {
	m_sites.clear();
	m_sites.reserve(fieldSites);
	for (u16 b = 0; b < blocks.size(); ++b) {
		const auto& ir = blocks[b];
		for (u16 r = 0; r < ir.instructions.size(); ++r) {
			const auto* field = std::get_if<NativeTableAccess>(&ir.instructions[r].operation);
			if (!field || field->keyKind != NativeTableKey::Field || field->mode == NativeTableMode::ReadMethod || field->receiver < 0) continue;
			const auto id = ir.values.rows[r].inputs[0];
			if (id.open()) continue;
			if (const auto k = nativeImageConstant(constants, field->key)) {
				if (id.site >= NativeValueId::Capture) {
					// The pre-roll and its copy share the admitted closed cell, not
					// the temporary VM slot through which each GETUP reads it.
					if (peeled) m_sites.push_back({asStringId(*k), b, r,
						{static_cast<u16>(id.lane), static_cast<u16>(id.site - NativeValueId::Capture)}, bool(field->prototype)});
					continue;
				}
				// MOV and fixed returns already name their source. Use it if
				// its physical name still holds that definition.
				const auto receiver = id.lane >= 0 && id.lane != field->receiver && ir.values.before(ir.instructions, r, id.lane) == id
					? id.lane : field->receiver;
				m_sites.push_back({asStringId(*k), b, r, {static_cast<u16>(receiver)}, bool(field->prototype)});
			}
		}
	}
	if (m_sites.size() < 2 || m_sites.front().block == m_sites.back().block) return;

	std::ranges::sort(m_sites, {}, [](const Site& s) { return std::tuple{s.key, s.receiver, s.inherited}; });
	if (std::ranges::adjacent_find(m_sites, [](const Site& a, const Site& b) {
		return a.key == b.key && a.block != b.block;
	}) == m_sites.end()) return;
	buildPredecessors(blocks);
	const size_t count = selectFields(blocks);
	if (!count) return;
	solveAvailability(blocks, constants, count, indexKey);
	placeParameters(blocks, count);
}

void NativeRegionFields::buildPredecessors(std::span<const NativeIrBlock> blocks) {
	m_blocks.assign(blocks.size(), {});
	m_predNext.resize(blocks.size() * 2);
	m_pending.clear();
	// Every independently callable component needs an unproved origin.
	// Private frames enter only via actual call/branch edges, never via
	// a cloned PC which left native execution earlier in the callee.
	for (u16 root = 0; root < blocks.size(); ++root) {
		if (blocks[root].entry == NativeIrBlock::Local || m_blocks[root].reachable) continue;
		m_blocks[root].root = m_blocks[root].reachable = true;
		m_pending.push_back(root);
		while (!m_pending.empty()) {
			const auto b = m_pending.back(); m_pending.pop_back();
			const auto edges = blocks[b].successors;
			for (u16 e = 0; e < edges.size(); ++e) {
				const auto target = edges[e];
				if (target == blocks.size() || (e && target == edges[0])) continue;
				auto& dest = m_blocks[target];
				const u16 link = b * 2 + e;
				m_predNext[link] = std::exchange(dest.firstPred, link + 1);
				if (!dest.reachable) { dest.reachable = true; m_pending.push_back(static_cast<u16>(target)); }
			}
		}
	}
}

size_t NativeRegionFields::selectFields(std::span<const NativeIrBlock> blocks) {
	std::erase_if(m_sites, [&](const Site& s) { return !m_blocks[s.block].reachable; });
	const auto byKey = [](const Site& s) { return std::tuple{s.key, s.receiver, s.inherited}; };
	const bool privateSites = std::ranges::any_of(m_sites, [&](const Site& s) { return blocks[s.block].entry != NativeIrBlock::Public; });
	// Pick a live witness for the receiver, not the formal's register number.
	// Only compare names that actually access this semantic key.
	for (size_t first = 0; privateSites && first < m_sites.size();) {
		const auto key = m_sites[first].key;
		m_pending.clear();
		size_t end = first;
		do {
			const auto receiver = m_sites[end++].receiver;
			if (receiver.loop) continue;
			const auto slot = receiver.index;
			if (m_pending.empty() || m_pending.back() != slot) m_pending.push_back(slot);
		} while (end < m_sites.size() && m_sites[end].key == key);
		if (m_pending.size() > 1) for (auto& site : std::span(m_sites).subspan(first, end - first)) {
			const auto& ir = blocks[site.block];
			if (site.receiver.loop || ir.entry == NativeIrBlock::Public) continue;
			const auto value = ir.values.rows[site.row].inputs[0];
			for (const auto slot : m_pending) {
				if (slot >= site.receiver.index) break;
				if (sameReceiver(blocks, site.block, value, ir.values.before(ir.instructions, site.row, slot))) {
					site.receiver.index = slot;
					break;
				}
			}
		}
		first = end;
	}
	std::ranges::sort(m_sites, {}, [](const Site& s) { return std::tuple{s.key, s.receiver, s.inherited, s.block, s.row}; });
	m_candidates.clear();
	for (size_t first = 0; first < m_sites.size();) {
		size_t end = first + 1, distinct = 1;
		while (end < m_sites.size() && byKey(m_sites[end]) == byKey(m_sites[first])) {
			distinct += m_sites[end].block != m_sites[end - 1].block;
			++end;
		}
		if (distinct > 1) m_candidates.push_back({first, end, distinct});
		first = end;
	}
	const size_t count = std::min<size_t>(width, m_candidates.size());
	if (!count) return 0;
	std::ranges::partial_sort(m_candidates, m_candidates.begin() + count, [](const auto& a, const auto& b) {
		if (a.blocks != b.blocks) return a.blocks > b.blocks;
		if (a.end - a.first != b.end - b.first) return a.end - a.first > b.end - b.first;
		return a.first < b.first;
	});
	const auto& last = blocks.back();
	m_rows.assign(last.values.firstRow + last.instructions.size(), {});
	for (size_t f = 0; f < count; ++f) {
		const auto& c = m_candidates[f];
		const auto& site = m_sites[c.first];
		auto& param = m_fields[f];
		param = {site.receiver, {site.key}};
		for (const auto& s : std::span(m_sites).subspan(c.first, c.end - c.first)) {
			const auto& ir = blocks[s.block];
			const auto& inst = ir.instructions[s.row];
			const auto& op = std::get<NativeTableAccess>(inst.operation);
			auto& row = m_rows[ir.values.firstRow + s.row];
			row.field = 1u << f;
			if (!s.inherited) row.node = row.field << width;
			auto& lookup = param.lookup;
			if (!lookup.hash.count && !lookup.prototype)
				lookup = {site.key, op.hash, op.prototype};
		}
	}
	return count;
}

void NativeRegionFields::solveAvailability(std::span<const NativeIrBlock> blocks, std::span<const NativeImageConstant> constants, size_t count, StringId indexKey) {
	// The meet is independent for location and contents. Inserting/growing
	// or running a metamethod exits the inline path. An admitted may-alias
	// scalar store kills contents, never its node. A new receiver kills both.
	m_pending.clear();
	for (u16 b = 0; b < blocks.size(); ++b) {
		auto& state = m_blocks[b];
		if (!state.reachable) continue;
		const auto& ir = blocks[b];
		for (size_t r = 0; r < ir.instructions.size(); ++r) {
			const auto& inst = ir.instructions[r];
			auto& row = m_rows[ir.values.firstRow + r];
			const auto effect = nativeHeapEffect(inst);
			if (effect == NativeHeapEffect::Boundary) row.killed = 0xff;
			const auto* access = std::get_if<NativeTableAccess>(&inst.operation);
			const auto* ref = std::get_if<NativeReferencedSlot>(&inst.operation);
			row.store = (access && access->mode == NativeTableMode::Write) || (ref && ref->write);
			const auto keyKind = access ? access->keyKind : ref ? ref->keyKind : NativeTableKey::Value;
			const auto key = row.store && keyKind == NativeTableKey::Field ? nativeImageConstant(constants, access ? access->key : ref->key) : std::nullopt;
			for (size_t f = 0; f < count; ++f) {
				const auto bit = 1u << f;
				const auto& param = m_fields[f];
				if (row.store && !(row.field & bit) && keyKind != NativeTableKey::Integer
					&& (!key || asStringId(*key) == param.lookup.key || (param.lookup.prototype && asStringId(*key) == indexKey))) row.killed |= bit;
				if (param.receiver.loop) continue; // Rebinding a VM slot does not rebind the capture.
				const auto slot = param.receiver.index;
				const auto& range = inst.slots.writes;
				if (slot >= nativeFrameSlotLimit(inst.operation) || (slot >= range.first && slot < range.end()
					&& !sameReceiver(blocks, b, ir.values.before(ir.instructions, r, slot), ir.values.before(ir.instructions, r + 1, slot))))
					row.rebound |= both(bit);
			}
			state.gen = ((state.gen & ~row.killed) | row.field | row.node) & ~row.rebound;
			state.pass &= ~(row.killed | row.rebound);
		}
		state.queued = true;
		m_pending.push_back(b);
	}
	while (!m_pending.empty()) {
		const auto b = m_pending.back(); m_pending.pop_back();
		auto& state = m_blocks[b];
		state.queued = false;
		u8 in = state.root ? 0 : 0xff;
		for (auto e = state.firstPred; in && e; e = m_predNext[e - 1]) in &= m_blocks[(e - 1) / 2].available;
		const u8 out = state.gen | (in & state.pass);
		if (std::exchange(state.available, out) == out) continue;
		for (const auto target : blocks[b].successors) if (target < blocks.size() && !m_blocks[target].queued) {
			m_blocks[target].queued = true; m_pending.push_back(static_cast<u16>(target));
		}
	}
}

void NativeRegionFields::placeParameters(std::span<NativeIrBlock> blocks, size_t count) {
	// Solve actual uses backwards before assigning a single spill or import.
	// A forwarded read is not a fresh node definition; a write supplies its
	// *new* SSA value. A merge consumes the incoming arm's definition.
	const auto demand = [](const Row& row, u8 after, u8& uses, u8& defs) -> u8 {
		after &= ~row.rebound;
		const u8 val = row.field, node = row.node;
		const u8 incomingValue = row.store ? 0 : row.available & val;
		uses = incomingValue | (incomingValue ? 0 : row.available & node);
		defs = (after & val & ~incomingValue) | (after & node & ~row.available);
		return ((after & ~(val | (node & ~row.available))) | uses) & ~row.killed;
	};
	for (u16 b = 0; b < blocks.size(); ++b) {
		auto& state = m_blocks[b];
		if (!state.reachable) continue;
		const auto& ir = blocks[b];
		u8 in = state.root ? 0 : 0xff;
		for (auto e = state.firstPred; in && e; e = m_predNext[e - 1]) in &= m_blocks[(e - 1) / 2].available;
		auto rows = std::span(m_rows).subspan(ir.values.firstRow, ir.instructions.size());
		for (auto& row : rows) {
			row.available = in & ~row.killed;
			in = (row.available | row.field | row.node) & ~row.rebound;
		}
		u8 uses, defs;
		for (size_t r = rows.size(); r-- > 0;) {
			state.uses = demand(rows[r], state.uses, uses, defs);
			state.livePass = demand(rows[r], state.livePass, uses, defs);
		}
		state.queued = true;
		m_pending.push_back(b);
	}
	u8 crossing = 0;
	const auto liveOut = [&](const NativeIrBlock& ir) {
		u8 out = 0;
		for (auto s : ir.successors) if (s < blocks.size()) out |= m_blocks[s].live;
		return out;
	};
	while (!m_pending.empty()) {
		const auto b = m_pending.back(); m_pending.pop_back();
		auto& state = m_blocks[b];
		state.queued = false;
		const u8 live = state.uses | (state.livePass & liveOut(blocks[b]));
		if (std::exchange(state.live, live) == live) continue;
		crossing |= live;
		for (auto e = state.firstPred; e; e = m_predNext[e - 1]) {
			const u16 pred = (e - 1) / 2;
			if (!m_blocks[pred].queued) { m_blocks[pred].queued = true; m_pending.push_back(pred); }
		}
	}
	if (!crossing) return;
	for (size_t b = 0; b < blocks.size(); ++b) {
		if (!m_blocks[b].reachable) continue;
		auto& ir = blocks[b];
		u8 live = liveOut(ir);
		auto& params = ir.fieldParams;
		params.fields = std::span(m_fields).first(count);
		params.valuesIn = m_blocks[b].live & ((1u << width) - 1);
		params.nodesIn = m_blocks[b].live >> width;
		params.valuesOut = live & ((1u << width) - 1);
		for (size_t r = ir.instructions.size(); r-- > 0;) {
			const auto& row = m_rows[ir.values.firstRow + r];
			u8 uses, defs;
			live = demand(row, live, uses, defs);
			if (!((row.field | row.node) & crossing)) continue;
			const auto f = static_cast<u8>(std::countr_zero(row.field));
			auto& op = std::get<NativeTableAccess>(ir.instructions[r].operation);
			const u8 home = NATIVE_LOCAL_VALUE_HOMES + f;
			uses &= crossing; defs &= crossing;
			if (uses & row.field) op.fieldValueInput = home;
			if (defs & row.field) op.retainValue = NativeRetainedValue{home, true};
			const u8 node = row.node;
			if ((uses | defs) & node) op.fieldNode = NativeTableAccess::NodeHome{
				static_cast<u8>(NATIVE_OWN_FIELD_TEMPORARIES + f), bool(uses & node)};
		}
	}
}

} // namespace bmsx
