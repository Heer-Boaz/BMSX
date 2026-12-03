#include "machine/cpu/jit/ir/value_flow.h"

#include <bit>
#include "machine/cpu/jit/ir/memory_values.h"
#include "machine/cpu/jit/ir/region.h"

namespace bmsx {
static_assert(NATIVE_REGION_MAX_INSTRUCTIONS < NativeValueId::Definition);
static_assert(NATIVE_BLOCK_MAX_INSTRUCTIONS <= std::numeric_limits<u64>::digits);

NativeValueId NativeBlockValues::before(std::span<const NativeInstruction> instructions, size_t row, NativeSlot slot) const {
	const u64 definitions = NativeSlotBoundary::at(writes, slot);
	const u64 prefix = row < 64 ? definitions & ((u64{1} << row) - 1) : definitions;
	if (!prefix) return parameter(slot);
	const size_t producer = std::bit_width(prefix) - 1;
	const auto& instruction = instructions[producer];
	const auto& range = instruction.slots.writes;
	const auto& values = rows[producer];
	if (range.count == 1 || std::holds_alternative<NativeClearSlots>(instruction.operation))
		return values.result;
	if (const auto* access = std::get_if<NativeTableAccess>(&instruction.operation); access && access->mode == NativeTableMode::ReadMethod)
		return slot == range.first ? values.result : values.inputs[0];
	return {static_cast<u16>((range.open ? NativeValueId::Open : NativeValueId::Definition) + firstRow + producer),
		static_cast<NativeValueRef>(slot)};
}

void NativeRegionValues::build(std::span<NativeIrBlock> blocks, size_t instructionCount, std::span<const NativeImageConstant> constants) {
	m_rows.clear();
	m_rows.resize(instructionCount);
	m_writes.clear();
	m_writes.reserve(2 * instructionCount); // borrowed timelines remain at fixed addresses
	NativeMemoryValues memory(constants);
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
		memory.beginBlock();
		for (size_t row = 0; row < rows.size(); ++row) {
			const auto& instruction = instructions[row];
			const u16 site = static_cast<u16>(NativeValueId::Definition + first + row);
			auto& values = rows[row];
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
			memory.transfer(block, static_cast<u8>(row), values);
		}
		first += rows.size();
	}
}

} // namespace bmsx
