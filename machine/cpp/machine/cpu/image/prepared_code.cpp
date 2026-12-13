#include "machine/cpu/cpu.h"
#include "machine/memory/memory.h"
#include "spec/blua32/image_format.h"

#include <algorithm>

namespace bmsx {

PreparedCode& CPU::prepareRomCode(Blua32ExecutionImage& image, u32 version) {
	auto& directory = image.romFunctions;
	auto& prepared = directory.prepared[version];
	const auto& v = directory.versions[version];
	prepared = PreparedCode::create(directory.tableAddress + version * BLUA32_FUNCTION_RECORD_SIZE, v.entry,
		v.constantBase, v.constantCount, static_cast<i32>(version), directory.text + (v.entry.codeAddress - directory.textAddress));
	return *prepared;
}

// Prepared code of a latched RAM function. Its words stay writable: the
// write watch sends a store to them to invalidateMappedWords.
PreparedCode& CPU::ramCode(Blua32ExecutionImage& image, u32 functionAddress, const FunctionEntry& entry) {
	auto& list = image.ramCode[functionAddress];
	for (const auto& code : list) if (code->entry == entry) return *code;
	const u32 offset = entry.codeAddress - RAM_BASE;
	// Latched RAM functions have no function-local constant table.
	list.push_back(PreparedCode::create(functionAddress, entry, 0u, 0u, -1, m_memory.ramData() + offset));
	m_memory.ramWriteWatches().armCodeRange(offset, entry.codeByteCount);
	return *list.back();
}

// Words [first, end) of a function changed or must select their dispatch again.
void CPU::refreshCodeWords(PreparedCode& code, u32 first, u32 end) {
	for (u32 word = first; word < end; ++word) code.setDispatchOp(word, dispatchByte(DispatchOp::Refresh));
}

void CPU::refreshAllCode(Blua32ExecutionImage& image) {
	for (auto& code : image.romFunctions.prepared) if (code) refreshCodeWords(*code, 0u, code->length());
	for (auto& [address, list] : image.ramCode) for (auto& code : list) refreshCodeWords(*code, 0u, code->length());
}

// RAM bytes [address, end) changed: prepare overlapping RAM code again, and a fused predecessor.
void CPU::invalidateRamCode(u32 address, u32 end) {
	for (const auto& image : m_executionImagesByDomain) {
		if (!image) continue;
		for (auto& [record, list] : image->ramCode) for (auto& code : list) {
			if (code->firstPc >= end || code->endPc <= address) continue;
			const u32 changed = (std::max(address, code->firstPc) - code->firstPc) / INSTRUCTION_BYTES;
			const u32 first = changed == 0u ? 0u : changed - 1u;
			const u32 last = (std::min(end, code->endPc) - code->firstPc + INSTRUCTION_BYTES - 1u) / INSTRUCTION_BYTES;
			refreshCodeWords(*code, first, last);
		}
	}
}

} // namespace bmsx
