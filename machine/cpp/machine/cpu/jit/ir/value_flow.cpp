#include "machine/cpu/jit/ir/value_flow.h"

#include <bit>
#include "machine/cpu/jit/ir/memory_values.h"
#include "machine/cpu/jit/ir/region.h"

namespace bmsx {
static_assert(NATIVE_IR_MAX_INSTRUCTIONS < NativeValueId::Definition);
static_assert(NATIVE_BLOCK_MAX_INSTRUCTIONS <= std::numeric_limits<u64>::digits);

std::optional<Value> NativeBlockValues::literal(std::span<const NativeInstruction> regionRows, NativeValueId value) const {
	if (value.site == parameterSite) {
		const auto* incoming = parentValue(value.lane);
		if (incoming && incoming->tag && incoming->literal) return valueFromTag(*incoming->tag, *incoming->literal);
	} else if (value.defined() && value.lane >= 0) {
		const auto& producer = regionRows[value.instruction()].operation;
		if (const auto* k = std::get_if<NativeLiteral>(&producer)) return k->value;
	}
	return {};
}

NativeValueId NativeBlockValues::before(std::span<const NativeInstruction> instructions, size_t row, NativeSlot slot) const {
	const u64 definitions = NativeSlotBoundary::at(writes, slot);
	const u64 prefix = row < 64 ? definitions & ((u64{1} << row) - 1) : definitions;
	if (!prefix) return parameter(slot);
	const size_t producer = std::bit_width(prefix) - 1;
	const auto& instruction = instructions[producer];
	const auto& range = instruction.slots.writes;
	const auto& values = rows[producer];
	if (const auto* ret = std::get_if<NativeInlineReturn>(&instruction.operation); ret && slot - range.first < ret->copied())
		return before(instructions, producer, ret->first + slot - range.first);
	if (range.count == 1 || std::holds_alternative<NativeClearSlots>(instruction.operation)
		|| std::holds_alternative<NativeInlineEnter>(instruction.operation))
		return values.result;
	if (const auto* access = std::get_if<NativeTableAccess>(&instruction.operation); access && access->mode == NativeTableMode::ReadMethod)
		return slot == range.first ? values.result : values.inputs[0];
	return {static_cast<u16>((range.open ? NativeValueId::Open : NativeValueId::Definition) + firstRow + producer),
		static_cast<NativeValueRef>(slot)};
}

std::optional<NativeValueId> NativeIrBlock::outgoingValue(NativeValueRef lane) const {
	// Abandoned slots do not become arguments just because their physical storage survives.
	if (lane < 0 || lane >= nativeFrameSlotLimit(instructions.back().operation)
		|| (u32(lane) >= deadAfter.first && u32(lane) < deadAfter.end)) return {};
	return values.before(instructions, instructions.size(), lane);
}

NativeValueId nativeTraceOrigin(std::span<const NativeIrBlock> blocks, size_t b, size_t entry, NativeValueId id) {
	while (b > entry && id.site == blocks[b].values.parameterSite) {
		const auto arg = blocks[--b].outgoingValue(id.lane);
		if (!arg) break;
		id = *arg;
	}
	return id;
}

void NativeRegionValues::build(std::span<NativeIrBlock> blocks, std::span<const NativeInstruction> region, std::span<NativeNewReference> refs, std::span<const NativeImageConstant> constants, size_t fieldSites, std::span<const NativeInheritedValue> inherited, bool peeled, StringId indexKey) {
	m_rows.clear();
	m_rows.resize(region.size());
	m_writes.clear();
	m_writes.reserve(2 * region.size()); // borrowed timelines remain at fixed addresses
	const bool across = blocks.size() > 1 && fieldSites > 1 && !constants.empty();
	NativeMemoryValues memory(constants);
	const auto bind = [&](NativeIrBlock& block, bool optimize) {
		const auto& blockValues = block.values;
		const auto instructions = block.instructions;
		auto rows = std::span(m_rows).subspan(blockValues.firstRow, instructions.size());
		memory.beginBlock();
		for (size_t row = 0; row < rows.size(); ++row) {
			const auto& instruction = instructions[row];
			const u16 site = static_cast<u16>(NativeValueId::Definition + blockValues.firstRow + row);
			auto& values = rows[row];
			values = {};
			for (size_t op = 0; op < values.inputs.size(); ++op) {
				const auto selector = instruction.slots.reads[op];
				if (selector != NATIVE_NO_OPERAND) values.inputs[op] = selector < 0
					? NativeValueId{site, selector} : blockValues.before(instructions, row, selector);
			}
			const auto& range = instruction.slots.writes;
			if (range.count && !range.open) {
				const auto* move = std::get_if<NativeMove>(&instruction.operation);
				const auto* ret = std::get_if<NativeInlineReturn>(&instruction.operation);
				values.result = (move && move->conversion == ValueMoveKind::Copy) || (ret && ret->produced) ? values.inputs[0]
					: NativeValueId{site, static_cast<NativeValueRef>(range.first)};
			}
			if (optimize) memory.transfer(block, static_cast<u8>(row), values);
			else if (const auto* up = std::get_if<NativeUpvalueAccess>(&instruction.operation); up && up->loopHome)
				values.result = {static_cast<u16>(NativeValueId::Capture + block.loop.id), static_cast<i16>(*up->loopHome)};
		}
	};
	size_t first = 0;
	for (size_t index = 0; index < blocks.size(); ++index) {
		auto& block = blocks[index];
		const auto instructions = block.instructions;
		const size_t start = m_writes.size();
		for (size_t row = 0; row < instructions.size(); ++row) {
			const auto& range = instructions[row].slots.writes;
			if (range.count || range.open) {
				const u64 bit = u64{1} << row;
				m_writes.push_back({static_cast<int>(range.first), bit});
				m_writes.push_back({range.end(), bit});
			}
		}
		NativeSlotBoundary::seal(m_writes, start);
		auto rows = std::span(m_rows).subspan(first, instructions.size());
		auto& blockValues = block.values;
		blockValues = {rows, std::span(m_writes).subspan(start), static_cast<u16>(1 + index), static_cast<u16>(first)};

		if (!index) blockValues.inherited = inherited;
		bind(block, !across && refs.empty());
		first += rows.size();
	}
	if (!refs.empty()) m_referenceValues.forward(blocks, region, refs, constants);
	if (across) m_fields.plan(blocks, constants, fieldSites, peeled, indexKey);
	if (across || !refs.empty()) {
		for (auto& block : blocks) {
			for (unsigned fields = block.fieldParams.valuesIn; fields; fields &= fields - 1) {
				const auto f = std::countr_zero(fields);
				block.fieldParams.arguments[f] = block.values.parameter(-1 - f);
			}
			// A transit block passes these names through without rebinding rows.
			if (!refs.empty() || std::ranges::any_of(block.instructions, [](const auto& row) {
				return std::holds_alternative<NativeTableAccess>(row.operation) || std::holds_alternative<NativeUpvalueAccess>(row.operation);
			})) bind(block, true);
		}
	}
}

} // namespace bmsx
