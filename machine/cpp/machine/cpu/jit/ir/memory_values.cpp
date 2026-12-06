#include "machine/cpu/jit/ir/memory_values.h"
#include <bit>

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
		if (nativeHeapEffect(inst) == NativeHeapEffect::Boundary) m_count = 0;
		else if (const auto* ref = std::get_if<NativeReferencedSlot>(&inst.operation); ref && ref->write) {
			if (ref->keyKind == NativeTableKey::Value) m_count = 0;
			else if (ref->keyKind == NativeTableKey::Field) {
				const auto k = nativeImageConstant(m_constants, ref->key);
				auto fields = std::span(m_fields).first(m_count);
				m_count = k ? std::ranges::remove(fields, asStringId(*k), &Field::key).begin() - fields.begin() : 0;
			}
		}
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
	if (table->retainValue) {
		const auto f = table->retainValue->home - NATIVE_LOCAL_VALUE_HOMES;
		block.fieldParams.arguments[f] = write ? values.inputs[2] : values.result;
	}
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
	if (table->fieldValueInput) {
		const auto home = *table->fieldValueInput;
		const auto bits = block.fieldParams.arguments[home - NATIVE_LOCAL_VALUE_HOMES];
		const auto target = table->value;
		const bool targetHasValue = before(target) == bits;
		if (targetHasValue || (field != fields.end() && field->value == bits && field->selector >= 0
			&& before(field->selector) == bits)) {
			copy(target, targetHasValue ? target : field->selector, bits);
		} else {
			const auto& load = inst.operation.emplace<NativeForwardedLoad>(target, home);
			inst.slots = load.slots();
			values = {.inputs = {bits}, .result = bits};
		}
		return;
	}
	if (table->prototype) return; // A prototype value is not a local own-node definition.
	if (field != fields.end() && !(table->fieldNode && !table->fieldNode->input) && !table->retainValue) {
		const NativeSlot target = table->value;
		if (before(target) == field->value || (field->selector >= 0 && before(field->selector) == field->value)
			|| (field->selector < 0 && nativeImageConstant(m_constants, -1 - field->selector))) {
			copy(target, before(target) == field->value ? static_cast<i16>(target) : field->selector, field->value);
			return;
		}
		// The last guest name is gone. Allocate only the interval between
		// this actual definition and its use; no homes survive a public exit.
		auto& seed = std::get<NativeTableAccess>(block.instructions[field->row].operation);
		if (seed.retainValue && seed.retainValue->home >= NATIVE_LOCAL_VALUE_HOMES) {
			// This use was not proved on the regional interval (e.g. the
			// receiver was rebound). It cannot borrow that spill slot.
			*field = {receiver, values.result, symbol, table->value, row};
			return;
		}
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
	} else if (field == fields.end()) m_fields[m_count++] = {receiver, values.result, symbol, table->value, row};
	else *field = {receiver, values.result, symbol, table->value, row};
}

namespace {
void finishIntervals(NativeIrBlock& block, u8 outgoingTags) {
	// Fault folding can truncate a lifetime. Inspect the remaining SSA
	// uses, not the tag of the original guest slot: an untyped consumer
	// needs both lanes, a typed consumer only the payload.
	unsigned read = unsigned(block.fieldParams.valuesOut) << NATIVE_LOCAL_VALUE_HOMES;
	unsigned tag = unsigned(outgoingTags) << NATIVE_LOCAL_VALUE_HOMES;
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

} // namespace

void NativeMemoryValues::finishRegion(std::span<NativeIrBlock> blocks, NativeBackwardFlow& flow) {
	// Only an untyped use or an actual edge guard consumes a stored tag.
	// Folded branches and completed fault prefixes no longer need their lanes.
	bool crossing = false;
	for (auto& block : blocks) {
		auto& p = block.fieldParams;
		if (p.fields.empty()) continue;
		crossing = true;
		u8 used = 0, defined = 0;
		for (const auto& inst : block.instructions) {
			if (const auto* read = std::get_if<NativeForwardedLoad>(&inst.operation);
				read && !read->tag && read->home >= NATIVE_LOCAL_VALUE_HOMES)
				used |= (1u << (read->home - NATIVE_LOCAL_VALUE_HOMES)) & ~defined;
			if (const auto* access = std::get_if<NativeTableAccess>(&inst.operation);
				access && access->retainValue && access->retainValue->home >= NATIVE_LOCAL_VALUE_HOMES)
				defined |= 1u << (access->retainValue->home - NATIVE_LOCAL_VALUE_HOMES);
		}
		p.tagsIn = used;
		p.definedValues = defined;
	}
	const auto successorTags = [&](const NativeIrBlock& block) {
		u8 out = 0;
		for (size_t edge = 0; edge < block.successors.size(); ++edge) {
			const auto s = block.successors[edge];
			if (s < blocks.size()) out |= blocks[s].fieldParams.tagsIn | block.fieldParams.edgeTagGuards[edge];
		}
		return out;
	};
	if (crossing) {
		flow.solve([&](size_t i) {
			auto& b = blocks[i];
			const u8 in = b.fieldParams.tagsIn | (successorTags(b) & b.fieldParams.valuesIn & ~b.fieldParams.definedValues);
			return std::exchange(b.fieldParams.tagsIn, in) != in;
		});
	}
	for (auto& block : blocks) {
		u8 tags = 0;
		if (!block.fieldParams.fields.empty()) {
			u8 values = 0, nodes = 0;
			for (auto s : block.successors) if (s < blocks.size()) {
				values |= blocks[s].fieldParams.valuesIn;
				nodes |= blocks[s].fieldParams.nodesIn;
			}
			block.fieldParams.valuesOut = values;
			block.fieldParams.nodesOut = nodes;
			tags = successorTags(block);
		}
		finishIntervals(block, tags);
	}
}

} // namespace bmsx
