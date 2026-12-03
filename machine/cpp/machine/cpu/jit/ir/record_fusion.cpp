#include "machine/cpu/jit/ir/region.h"

#include <algorithm>

#include "machine/cpu/table.h"
#include "machine/memory/mapped_page.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {
namespace {

// Follow only the sequence represented by the current compilation. The
// ordinary entries stay available for other predecessors.
bool collectRecordFields(std::span<const u16> successors, std::span<const NativeIrBlock> blocks,
	std::span<const NativeIrExit> exits, const NativeTableAllocation& allocation,
	std::span<const NativeImageConstant> constants, u32 pagePc, NativeRecordPlan& record, bool recorded) {
	auto entry = successors.begin();
	const NativeIrBlock* block = nullptr;
	size_t row = 0;
	for (u32 field = 0; field < record.count; ++field) {
		if (!block || row == block->instructions.size()) {
			// An independent entry at a WIDE body isn't on this fallthrough.
			// A trace already names the exact next occurrence, including in
			// unrolled loops. Never borrow stores from another iteration.
			if (!recorded)
				while (entry != successors.end() && blocks[*entry].firstPc < record.nextPc) ++entry;
			if (entry == successors.end() || blocks[*entry].frame) return false;
			block = &blocks[*entry++];
			row = 0;
		}
		const auto& inst = block->instructions[row++];
		const auto* store = std::get_if<NativeTableAccess>(&inst.operation);
		if (inst.pc != record.nextPc || !store || store->mode != NativeTableMode::Write
			|| store->keyKind != NativeTableKey::Field || store->receiver != allocation.result
			|| store->value == allocation.result) return false;
		// A decoded WIDE head at the page tail does not make its body immutable.
		const auto& checked = exits[block->firstSideExit + *inst.slow];
		if (checked.lastPc - pagePc >= MAPPED_PAGE_BYTE_SIZE) return false;
		const auto constant = nativeImageConstant(constants, static_cast<u32>(store->key));
		if (!constant || !valueIsString(*constant)) return false;
		const auto key = asStringId(*constant);
		const auto end = record.keys.begin() + field;
		// Different constant selectors can name the same interned key.
		// Ordered assignments own that case; it is not a record template.
		if (std::find(record.keys.begin(), end, key) != end) return false;
		record.keys[field] = key;
		record.operands[field] = store->value;
		if (store->value >= 0)
			record.requiredSlots = std::max(record.requiredSlots, static_cast<u32>(store->value) + 1u);
		record.lastInstructionPc = inst.pc;
		record.lastWordPc = checked.lastPc;
		record.nextPc = checked.nextPc;
	}
	return true;
}

} // namespace

void NativeIrRegion::planRecordConstructors(std::span<const u16> order, std::span<const NativeImageConstant> constants, bool recorded) {
	for (size_t index = 0; index < order.size(); ++index) {
		auto& entry = m_blocks[order[index]];
		if (entry.frame) continue;
		auto* allocation = std::get_if<NativeTableAllocation>(&entry.instructions.back().operation);
		const u32 immutablePagePc = entry.firstPc & ~MAPPED_PAGE_BYTE_MASK;
		if (!allocation || allocation->arraySize != 0 || entry.terminal.lastPc - immutablePagePc >= MAPPED_PAGE_BYTE_SIZE)
			continue;
		const auto count = static_cast<u32>(allocation->hashSize);
		if (count < 2 || count > TABLE_RECORD_FIELDS_MAX
			|| entry.instructions.size() + count > NATIVE_BLOCK_MAX_INSTRUCTIONS) continue;

		NativeRecordPlan record;
		record.count = count;
		record.requiredSlots = static_cast<u32>(allocation->result) + 1u;
		record.nextPc = entry.terminal.nextPc;
		if (!collectRecordFields(order.subspan(index + 1), m_blocks, m_sideExits, *allocation, constants, immutablePagePc, record, recorded))
			continue;
		record.layout = TableRecord::planStringRecord(std::span(record.keys).first(count));
		entry.sourceWords = std::max(entry.sourceWords, static_cast<u16>((record.nextPc - entry.firstPc) / INSTRUCTION_BYTES));
		allocation->record = static_cast<NativeRecordId>(m_records.size());
		m_records.push_back(std::move(record));
	}
}

} // namespace bmsx
