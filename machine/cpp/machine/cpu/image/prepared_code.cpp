#include "machine/cpu/cpu.h"
#include "machine/cpu/frames/upvalue.h"
#include "machine/cpu/values/table.h"
#include "machine/memory/memory.h"
#include "spec/blua32/image_format.h"

#include <algorithm>

namespace bmsx {

PreparedCode& CPU::romCode(Blua32ExecutionImage& image, u32 address) {
	auto& rom = image.romFunctions;
	auto& code = rom.prototypes[(address - rom.tableAddress) / BLUA32_FUNCTION_RECORD_SIZE];
	if (!code.words) code.prepare(image.constPool.slots() + code.entry.constantBase);
	return code;
}

// Prepared code of a latched RAM function. Its words stay writable: the
// write watch sends a store to them to invalidateMappedWords.
PreparedCode& CPU::ramCode(Blua32ExecutionImage& image, u32 functionAddress, const LatchedEntry& binding) {
	const auto& [entry, poolCell] = binding;
	auto& list = image.ramCode[functionAddress];
	for (const auto& code : list) if (code->entry == entry && code->poolCell == poolCell) return *code;
	const Value* constants = nullptr;
	if (entry.constantCount) {
		if (!poolCell) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const Value owner = Upvalue::load(m_memory, poolCell);
		if (valueTag(owner) != ValueTag::Table) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const TableRecord pool(m_heap, valuePayload(owner));
		const u32 size = pool.arrayCapacity();
		if (entry.constantBase > size || entry.constantCount > size - entry.constantBase)
			throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		constants = pool.values(size).data() + entry.constantBase;
	}
	const u32 offset = entry.codeAddress - RAM_BASE;
	list.push_back(std::make_unique<RamCode>(binding));
	list.back()->prepare(constants);
	m_memory.ramWriteWatches().armCodeRange(offset, entry.codeByteCount);
	return *list.back();
}

// A dispatch view borrows the pool; it must not extend its lifetime or
// outlive the reuse of the cell and its array by another load().
void CPU::retireDeadRamCode() {
	for (auto& image : m_executionImagesByDomain) if (image) {
		auto& cache = image->ramCode;
		for (auto it = cache.begin(); it != cache.end();) {
			auto& list = it->second;
			std::erase_if(list, [this](const auto& code) {
				return code->poolCell && !m_heap.isAlive(code->poolCell);
			});
			if (list.empty()) it = cache.erase(it);
			else ++it;
		}
	}
}

// Words [first, end) of a function changed or must select their dispatch again.
void CPU::refreshCodeWords(PreparedCode& code, u32 first, u32 end) {
	for (u32 word = first; word < end; ++word) code.setDispatchOp(word, dispatchByte(DispatchOp::Refresh));
}

void CPU::refreshAllCode(Blua32ExecutionImage& image) {
	for (auto& code : image.romFunctions.prototypes) if (code.words) refreshCodeWords(code, 0u, code.length());
	for (auto& [address, list] : image.ramCode) for (auto& code : list) refreshCodeWords(*code, 0u, code->length());
}

// RAM bytes [address, end) changed: prepare overlapping RAM code again.
void CPU::invalidateRamCode(u32 address, u32 end) {
	for (const auto& image : m_executionImagesByDomain) {
		if (!image) continue;
		for (auto& [record, list] : image->ramCode) for (auto& code : list) {
			if (code->entry.codeAddress >= end || code->endPc() <= address) continue;
			const u32 first = (std::max(address, code->entry.codeAddress) - code->entry.codeAddress) / INSTRUCTION_BYTES;
			const u32 last = (std::min(end, code->endPc()) - code->entry.codeAddress + INSTRUCTION_BYTES - 1u) / INSTRUCTION_BYTES;
			refreshCodeWords(*code, first, last);
		}
	}
}

} // namespace bmsx
