#include "machine/cpu/jit/ir/region.h"

namespace bmsx {

// CSE the guarded hash extent and node vector, not the contents of the
// predicted slot. Follow only the recorded predecessor; no other entry can
// reach a use without its dominating definition.
void NativeRecordedHashes::plan(std::span<NativeIrBlock> irBlocks, size_t observedFields) {
	m_blocks.assign(irBlocks.size(), {});
	m_sites.clear();
	m_sites.reserve(observedFields);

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

	u16 tick = 0;
	for (u16 b = 0; b < irBlocks.size(); ++b) {
		auto& ir = irBlocks[b];
		auto& block = m_blocks[b];
		if (b != 0 && ir.incoming == 1 && ir.entry == NativeIrBlock::Local
			&& std::ranges::find(irBlocks[b - 1].successors, b) != irBlocks[b - 1].successors.end())
			block.pred = b - 1;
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
			u16 found = none;
			for (u16 at = b; !name.open() && at != none && found == none; at = m_blocks[at].pred) {
				for (auto s = m_blocks[at].last; s != none; s = m_sites[s].previous)
					if (m_sites[s].receiver == name && m_sites[s].op->hash.count == field->hash.count) { found = s; break; }
			}
			if (found != none) {
				const auto ref = m_sites[found].op->hashRef;
				field->hashInput = true;
				field->hashRef = ref;
				auto& last = m_sites[m_sites[ref - 1].lastUse];
				last.op->nextHashUse = tick - last.tick;
				m_sites[ref - 1].lastUse = self;
			}
			m_sites.push_back({name, field, block.last, tick, self});
			block.last = self;
		}
	}
}

} // namespace bmsx
