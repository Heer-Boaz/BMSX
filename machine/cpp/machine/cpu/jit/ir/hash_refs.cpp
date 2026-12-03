#include "machine/cpu/jit/ir/region.h"

namespace bmsx {

// CSE the guarded hash extent and node vector, not the contents of the
// predicted slot. Follow only the recorded predecessor. A public entry
// between definition and use must admit the same table operand itself.
bool NativeRecordedHashes::plan(std::span<NativeIrBlock> irBlocks, std::span<const u16> path,
	size_t sourceRows, size_t observedFields) {
	m_blocks.assign(irBlocks.size(), {});
	m_sites.clear();
	m_sites.reserve(observedFields);
	m_imports.clear();
	for (const auto& ir : irBlocks) for (auto dest : ir.successors)
		if (dest < m_blocks.size()) ++m_blocks[dest].incoming;

	// lj_record_call changes the base, not the argument TRefs. Substitute
	// private block parameters in *both* operands of CSE. Two sibling
	// callees may use the same formal slot for different actual arguments.
	const auto argument = [&](u16 pred, i16 lane) {
		const auto& ir = irBlocks[pred];
		return ir.values.before(ir.instructions, ir.instructions.size(), lane);
	};
	const auto canonical = [&](u16 b, NativeValueId id) {
		while (irBlocks[b].entry == NativeIrBlock::Local && id.site == irBlocks[b].values.parameterSite && id.lane >= 0) {
			const auto pred = m_blocks[b].pred;
			if (pred == none || nativeFrameDropsSlot(irBlocks[pred].instructions.back().operation, id.lane)) break;
			id = argument(pred, id.lane);
			b = pred;
		}
		return id;
	};

	u16 previous = none, tick = 0;
	for (const u16 b : path) {
		auto& ir = irBlocks[b];
		auto& block = m_blocks[b];
		if (previous != none && block.incoming == 1 && ir.entry != NativeIrBlock::ParentSnapshot
			&& std::ranges::find(irBlocks[previous].successors, b) != irBlocks[previous].successors.end())
			block.pred = previous;
		previous = b;
		for (u16 r = 0; r < ir.instructions.size(); ++r, ++tick) {
			auto& op = ir.instructions[r].operation;
			if (nativeHeapEffect(op) == NativeHeapEffect::Boundary) {
				block.pred = block.last = none;
				continue;
			}
			auto* field = std::get_if<NativeTableAccess>(&op);
			if (!field || !field->hash.count || field->loopField || (field->fieldNode && field->fieldNode->input)
				|| (field->ownFieldAddress && ir.ownFieldAddresses[*field->ownFieldAddress].definingRow != r)) continue;
			auto receiver = ir.values.rows[r].inputs[0];
			const u16 self = static_cast<u16>(m_sites.size());
			field->hashRef = self + 1;
			const auto name = canonical(b, receiver);
			auto id = name;
			m_entries.clear();
			u16 at = b, found = none;
			while (!id.open()) {
				const auto& scan = m_blocks[at];
				for (auto s = scan.last; s != none; s = m_sites[s].previous)
					if (m_sites[s].receiver == id && m_sites[s].op->hash.count == field->hash.count) { found = s; break; }
				if (found != none || scan.pred == none || receiver.lane < 0
					|| receiver.site != irBlocks[at].values.parameterSite) break;
				const auto& pred = irBlocks[scan.pred];
				if (nativeFrameDropsSlot(pred.instructions.back().operation, receiver.lane)) break;
				const bool publicEntry = irBlocks[at].entry == NativeIrBlock::Public;
				if (publicEntry) m_entries.push_back({at, static_cast<u16>(receiver.lane)});
				receiver = argument(scan.pred, receiver.lane);
				if (publicEntry) id = canonical(scan.pred, receiver);
				at = scan.pred;
			}
			if (found != none) {
				const auto ref = m_sites[found].op->hashRef;
				// Two parameter names equal on the hot edge can be unrelated
				// on public dispatch. Never bind one import to both names.
				size_t added = 0;
				for (const auto hop : m_entries) {
					auto i = m_blocks[hop.block].input;
					while (i != none && m_imports[i].input.ref != ref) i = m_imports[i].next;
					if (i == none) m_entries[added++] = hop;
					else if (m_imports[i].input.receiver != hop.slot) { found = none; break; }
				}
				if (found != none) {
					// Independent entries emit IR too: limit their aggregate
					// before allocating it, like LuaJIT's maxrecord limit.
					if (sourceRows + m_imports.size() + added > NATIVE_REGION_MAX_INSTRUCTIONS) return false;
					for (const auto hop : std::span(m_entries).first(added)) {
						auto& head = m_blocks[hop.block].input;
						m_imports.push_back({{ref, hop.slot, field->hash.count}, head});
						head = static_cast<u16>(m_imports.size() - 1);
					}
					field->hashInput = true;
					field->hashRef = ref;
					auto& last = m_sites[m_sites[ref - 1].lastUse];
					last.op->nextHashUse = tick - last.tick;
					m_sites[ref - 1].lastUse = self;
				}
			}
			m_sites.push_back({name, field, block.last, tick, self});
			block.last = self;
		}
	}
	m_inputs.clear();
	m_inputs.reserve(m_imports.size());
	for (const u16 b : path) {
		auto& ir = irBlocks[b];
		const size_t first = m_inputs.size();
		for (auto i = m_blocks[b].input; i != none; i = m_imports[i].next) {
			const auto param = m_imports[i].input;
			m_inputs.push_back(param);
			ir.requiredSlots = std::max(ir.requiredSlots, u32{param.receiver} + 1);
		}
		ir.hashInputs = std::span(m_inputs).subspan(first);
	}
	return true;
}

} // namespace bmsx
