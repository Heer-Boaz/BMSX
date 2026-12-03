#include "machine/cpu/jit/ir/memory_values.h"

#include "machine/cpu/jit/ir/region.h"

namespace bmsx {

void NativeMemoryValues::transfer(NativeIrBlock& block, u8 row, NativeRowValues& values) {
	auto& inst = block.instructions[row];
	const auto& graph = block.values;
	const auto before = [&](NativeSlot slot) { return graph.before(block.instructions, row, slot); };
	const auto copy = [&](NativeSlot target, NativeValueRef source, NativeValueId bits) {
		auto& move = inst.operation.emplace<NativeMove>(target, source, ValueMoveKind::Copy);
		inst.slots = move.slots();
		values = {.inputs = {bits}, .result = bits};
	};
	if (const auto* up = std::get_if<NativeUpvalueAccess>(&inst.operation); up && up->loopHome) {
		const NativeValueId capture{static_cast<u16>(NativeValueId::Capture + block.loop.id), static_cast<i16>(*up->loopHome)};
		values.result = capture;
		if (before(up->slot) == capture) copy(up->slot, static_cast<NativeValueRef>(up->slot), capture);
		return;
	}
	auto* table = std::get_if<NativeTableAccess>(&inst.operation);
	if (!table) {
		if (nativeHeapEffect(inst.operation) == NativeHeapEffect::Boundary) m_count = 0;
		return;
	}
	const bool write = table->mode == NativeTableMode::Write;
	const auto key = table->keyKind == NativeTableKey::Field ? nativeImageConstant(m_constants, table->key) : std::nullopt;
	if (!key) {
		// In-capacity integer array stores cannot alias any string node.
		// A dynamic key or mutable key bank carries no such proof.
		if (write && table->keyKind != NativeTableKey::Integer) m_count = 0;
		return;
	}
	const auto symbol = asStringId(*key);
	const auto receiver = values.inputs[0];
	if (write) {
		// Distinct receiver IDs can denote the same table. Kill may-alias
		// stores, keep all different semantic keys, then name the new bits.
		auto fields = std::span(m_fields).first(m_count);
		m_count = std::ranges::remove(fields, symbol, &Field::key).begin() - fields.begin();
		m_fields[m_count++] = {receiver, values.inputs[2], symbol, table->value, row};
		return;
	}
	if (table->mode != NativeTableMode::Read) return;
	auto fields = std::span(m_fields).first(m_count);
	auto field = std::ranges::find_if(fields, [&](const auto& f) { return f.receiver == receiver && f.key == symbol; });
	if (field != fields.end()) {
		const NativeSlot target = table->value;
		if (before(target) == field->value || (field->selector >= 0 && before(field->selector) == field->value)
			|| (field->selector < 0 && nativeImageConstant(m_constants, -1 - field->selector))) {
			copy(target, before(target) == field->value ? static_cast<i16>(target) : field->selector, field->value);
			return;
		}
		// The last guest name is gone. Allocate only the interval between
		// this actual definition and its use; no homes survive a public exit.
		auto& seed = std::get<NativeTableAccess>(block.instructions[field->row].operation);
		const unsigned start = seed.retainValue ? m_lastUse[field->row] + 1u : field->row;
		const u64 interval = (~u64{0} >> (63 - row)) & (~u64{0} << start);
		const auto home = seed.retainValue ? m_occupied.begin() + seed.retainValue->home
			: std::ranges::find_if(m_occupied, [=](u64 used) { return !(used & interval); });
		if (home != m_occupied.end() && !(*home & interval)) {
			*home |= interval;
			seed.retainValue = NativeRetainedValue{static_cast<u8>(home - m_occupied.begin())};
			m_lastUse[field->row] = row;
			const auto& load = inst.operation.emplace<NativeForwardedLoad>(target, seed.retainValue->home);
			inst.slots = load.slots();
			values = {.inputs = {field->value}, .result = field->value};
			return;
		}
		*field = {receiver, values.result, symbol, table->value, row};
	} else m_fields[m_count++] = {receiver, values.result, symbol, table->value, row};
}

void NativeMemoryValues::finish(NativeIrBlock& block) {
	// Fault folding can truncate a lifetime. Inspect the remaining SSA
	// uses, not the tag of the original guest slot: an untyped consumer
	// needs both lanes, a typed consumer only the payload.
	unsigned read = 0, tag = 0;
	for (size_t i = block.instructions.size(); i-- > 0;) {
		auto& op = block.instructions[i].operation;
		if (auto* load = std::get_if<NativeForwardedLoad>(&op)) {
			const auto bit = 1u << load->home;
			load->lastUse = !(read & bit);
			read |= bit;
			if (!load->tag) tag |= bit;
		} else if (auto* field = std::get_if<NativeTableAccess>(&op); field && field->retainValue) {
			const auto bit = 1u << field->retainValue->home;
			if (!(read & bit)) field->retainValue.reset();
			else field->retainValue->needsTag = (tag & bit) != 0;
			read &= ~bit;
			tag &= ~bit;
		}
	}
}

} // namespace bmsx
