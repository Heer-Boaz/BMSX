#include "machine/cpu/jit/ir/region.h"

namespace bmsx {

void NativeLoopValues::bindFields(std::span<NativeIrBlock> blocks, std::span<const NativeImageConstant> constants,
	size_t fixedReads) {
	m_fields.clear();
	if (!fixedReads || constants.empty() || m_loopMembers.empty()) return;
	// Each admitted node has a read site in this component. Spans are
	// borrowed by member blocks until emission, not by the code cache.
	m_fields.reserve(std::min(fixedReads, m_imports.size() * NATIVE_LOOP_FIELD_HOMES));
	for (size_t first = 0; first < m_loopMembers.size();) {
		const auto& loop = blocks[m_loopMembers[first]].loop;
		const size_t start = first++;
		while (first < m_loopMembers.size() && blocks[m_loopMembers[first]].loop.id == loop.id) ++first;
		const auto members = std::span(m_loopMembers).subspan(start, first - start);
		const auto base = m_fields.size();
		for (const auto index : members) {
			auto& block = blocks[index];
			for (size_t i = 0; i < block.instructions.size() && m_fields.size() - base < NATIVE_LOOP_FIELD_HOMES; ++i) {
				const auto& row = block.instructions[i];
				const auto* field = std::get_if<NativeTableAccess>(&row.operation);
				if (!field || field->prototype || !field->readsFixedField() || field->predictedSlot < 0) continue;
				const auto receiver = block.values.rows[i].inputs[0];
				if (receiver.site != NativeValueId::Capture + loop.id) continue;
				const auto key = nativeImageConstant(constants, field->key);
				if (!key) continue;
				const auto symbol = asStringId(*key);
				const auto selected = std::span(m_fields).subspan(base);
				if (std::ranges::none_of(selected, [&](const auto& f) { return f.receiver == receiver.lane && f.lookup.key == symbol; }))
					m_fields.push_back({{symbol, row.pc, field->predictedSlot, field->hash}, static_cast<u8>(receiver.lane)});
			}
		}

		auto fields = std::span(m_fields).subspan(base);
		if (fields.empty()) continue;
		for (const auto index : members) {
			auto& block = blocks[index];
			block.loop.fields = fields;
			for (size_t i = 0; i < block.instructions.size(); ++i) {
				auto* table = std::get_if<NativeTableAccess>(&block.instructions[i].operation);
				if (!table || table->prototype || table->keyKind == NativeTableKey::Integer) continue;
				const auto key = table->keyKind == NativeTableKey::Field ? nativeImageConstant(constants, table->key) : std::nullopt;
				const auto receiver = block.values.rows[i].inputs[0];
				for (size_t f = 0; f < fields.size(); ++f) {
					auto& field = fields[f];
					if (key && asStringId(*key) != field.lookup.key) continue; // different semantic locations on *any* table
					if (table->mode == NativeTableMode::Write) field.readOnly = false; // receivers might alias
					if (key && receiver.site == NativeValueId::Capture + loop.id && receiver.lane == field.receiver
						&& table->mode != NativeTableMode::ReadMethod) {
						table->loopField = static_cast<u8>(f);
						if (!field.lookup.hash.count) field.lookup.hash = table->hash;
					}
				}
			}
		}
	}
}

} // namespace bmsx
