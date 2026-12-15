#include "machine/cpu/cpu.h"
#include "machine/cpu/frames/upvalue.h"
#include "machine/cpu/values/table.h"
#include "machine/memory/memory.h"
#include "spec/blua32/image_format.h"

#include <algorithm>

namespace bmsx {

// lj_func.c func_newL: set LFUNC->pc to proto_bc(pt). Materialize
// on first entry: load() pool faults belong to the invoking CALL.
// Copyright (C) 2005-2026 Mike Pall. See third_party/luajit/COPYRIGHT.
PreparedCode* CPU::bindClosure(CPU& cpu, u32 closure) {
	auto* image = cpu.executionImageForDomain(ClosureRecord::domain(cpu.m_memory, closure));
	const u32 record = ClosureRecord::prototype(cpu.m_memory, closure);
	PreparedCode* code;
	if (record - RAM_BASE < MAIN_RAM_SIZE) {
		code = &cpu.ramCode(*image, record, ClosureRecord::readLatchedEntry(cpu.m_memory, closure));
		++code->closureCount;
	} else {
		code = image->romCode(record);
	}
	auto& page = cpu.m_closurePages[(closure - RAM_BASE) >> MAPPED_PAGE_BYTE_SHIFT];
	if (!page) page = std::make_unique<ClosurePage>();
	page->pcs[(closure & MAPPED_PAGE_BYTE_MASK) >> GC_RECORD_SHIFT] = &code->header;
	++page->live;
	return code;
}

// Prepared code of a latched RAM function. Its words stay writable: the
// write watch sends a store to them to invalidateMappedWords.
PreparedCode& CPU::ramCode(Blua32ExecutionImage& image, u32 functionAddress, const LatchedEntry& binding) {
	const auto& [entry, poolCell] = binding;
	const auto found = image.ramCode.find(functionAddress);
	if (found != image.ramCode.end()) for (const auto& fn : found->second) {
		auto* code = PreparedCode::fromPc(fn.get());
		if (code->entry == entry && code->poolCell == poolCell) return *code;
	}
	const Value* constants = nullptr;
	if (entry.constantCount) {
		if (!poolCell) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const Value owner = Upvalue::load(m_memory, poolCell);
		if (valueTag(owner) != ValueTag::Table) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const TableRecord pool(m_heap, valuePayload(owner));
		const u32 size = pool.arrayCapacity();
		if (entry.constantBase > size || entry.constantCount > size - entry.constantBase)
			throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		constants = pool.values(size).data();
	}
	const u32 offset = entry.codeAddress - RAM_BASE;
	auto& list = found == image.ramCode.end() ? image.ramCode[functionAddress] : found->second;
	list.push_back(PreparedCode::create(functionAddress, entry, constants, poolCell, image.executionDomainId));
	m_memory.ramWriteWatches().armCodeRange(offset, entry.codeByteCount);
	return *PreparedCode::fromPc(list.back().get());
}

// Sweep the private field with its LFUNC. Siblings may share the same
// latched prototype, but it never keeps their capture cells alive.
void CPU::retireClosure(u32 address) {
	auto& page = m_closurePages[(address - RAM_BASE) >> MAPPED_PAGE_BYTE_SHIFT];
	if (!page) return;
	auto& pc = page->pcs[(address & MAPPED_PAGE_BYTE_MASK) >> GC_RECORD_SHIFT];
	if (!pc) return;
	auto* code = PreparedCode::fromPc(pc);
	pc = nullptr;
	if (!--page->live) page.reset();
	if (code->functionAddress - RAM_BASE >= MAIN_RAM_SIZE || --code->closureCount) return;
	auto& cache = executionImageForDomain(code->executionDomainId)->ramCode;
	auto it = cache.find(code->functionAddress);
	auto& list = it->second;
	std::erase_if(list, [entry = &code->header](const auto& fn) { return fn.get() == entry; });
	if (list.empty()) cache.erase(it);
}

// Words [first, end) of a function changed or must select their dispatch again.
void CPU::refreshCodeWords(PreparedCode& code, u32 first, u32 end) {
	for (u32 word = first; word < end; ++word) code.setDispatchOp(word, dispatchByte(DispatchOp::Refresh));
}

void CPU::refreshAllCode(Blua32ExecutionImage& image) {
	const auto refresh = [this](const PreparedCode::Function& fn) {
		auto* code = PreparedCode::fromPc(fn.get());
		refreshCodeWords(*code, 0u, code->length());
	};
	for (auto& fn : image.romFunctions.functions) if (fn) refresh(fn);
	for (auto& [address, list] : image.ramCode) for (auto& fn : list) refresh(fn);
}

// RAM bytes [address, end) changed: prepare overlapping RAM code again.
void CPU::invalidateRamCode(u32 address, u32 end) {
	for (const auto& image : m_executionImagesByDomain) {
		if (!image) continue;
		for (auto& [record, list] : image->ramCode) for (auto& fn : list) {
			auto* code = PreparedCode::fromPc(fn.get());
			if (code->entry.codeAddress >= end || code->endPc() <= address) continue;
			const u32 first = (std::max(address, code->entry.codeAddress) - code->entry.codeAddress) / INSTRUCTION_BYTES;
			const u32 last = (std::min(end, code->endPc()) - code->entry.codeAddress + INSTRUCTION_BYTES - 1u) / INSTRUCTION_BYTES;
			refreshCodeWords(*code, first, last);
		}
	}
}

} // namespace bmsx
