#include "machine/cpu/frames/closure.h"

#include <cstring>

#include "machine/cpu/image/execution_image.h"
#include "machine/memory/memory.h"

namespace bmsx::ClosureRecord {
namespace {
FunctionEntry readEntryTail(const Memory& memory, u32 tail) {
	return {
		memory.readRamRecordWord(tail),
		memory.readRamRecordWord(tail + 24u),
		memory.readRamRecordByte(tail + 4u),
		memory.readRamRecordByte(tail + 8u),
		memory.readRamRecordWord(tail + 12u),
		memory.readRamRecordWord(tail + 28u),
		memory.readRamRecordWord(tail + 32u),
	};
}
} // namespace

void initialize(Memory& memory, u32 address, const FunctionPrototype& prototype, u8 white, u32 count, bool latched) {
	const u32 flags = domainBits(prototype.executionDomainId) | (latched ? CLOSURE_LATCHED_PROTOTYPE : 0u);
	memory.writeRamRecordWord(address, static_cast<u32>(ValueTag::Closure) | (static_cast<u32>(white) << 8)
		| (flags << 16));
	memory.writeRamRecordWord(address + GC_RECORD_LINK, 0);
	memory.writeRamRecordWord(address - CLOSURE_COUNT_BEFORE, count);
	memory.writeRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS, prototype.functionAddress);
	// Emergency collection may trace the closure before the last cell is bound.
	if (count) {
		const u32 slots = captureWordAddress(address, 0) & RAM_RECORD_WORD_MASK;
		std::memset(memory.ramData() + slots, 0, count * sizeof(u32));
		memory.invalidateRamWrite(slots, count * sizeof(u32));
	}
	if (latched) {
		const u32 tail = captureWordAddress(address, count);
		memory.writeRamRecordWord(tail, prototype.entry.codeAddress);
		memory.writeRamRecordWord(tail + 4u, prototype.entry.numParams);
		memory.writeRamRecordWord(tail + 8u, prototype.entry.maxStack);
		memory.writeRamRecordWord(tail + 12u, prototype.entry.flags);
		memory.writeRamRecordWord(tail + 16u, prototype.upvalueTableAddress);
		memory.writeRamRecordWord(tail + 20u, prototype.recordUpvalueCount);
		memory.writeRamRecordWord(tail + 24u, prototype.entry.codeByteCount);
		memory.writeRamRecordWord(tail + 28u, prototype.entry.constantBase);
		memory.writeRamRecordWord(tail + 32u, prototype.entry.constantCount);
	}
}

FunctionPrototype readBinding(const Memory& memory, u32 address, BindingFlags binding,
	const Blua32RomFunctionDirectory& directory) {
	FunctionPrototype record{};
	record.functionAddress = memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS);
	record.executionDomainId = binding.domain();
	if (binding.latched()) {
		const u32 tail = captureWordAddress(address, captureCount(memory, address));
		record.entry = readEntryTail(memory, tail);
		record.upvalueTableAddress = memory.readRamRecordWord(tail + 16u);
		record.recordUpvalueCount = memory.readRamRecordWord(tail + 20u);
	} else {
		const u8* bytes = directory.findRecord(record.functionAddress);
		record.entry = FunctionEntry::fromRecord(bytes, directory.pc(record.functionAddress));
		record.upvalueTableAddress = readLE32(bytes + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET);
		record.recordUpvalueCount = readLE32(bytes + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET);
	}
	return record;
}

LatchedEntry readLatchedEntry(const Memory& memory, u32 address) {
	const u32 count = captureCount(memory, address);
	const auto entry = readEntryTail(memory, captureWordAddress(address, count));
	return {entry, entry.constantCount && count ? captureAddress(memory, address, count - 1u) : 0u};
}

void setCaptureAddress(Memory& memory, u32 address, u32 index, u32 reference) {
	memory.writeRamRecordWord(captureWordAddress(address, index), reference);
}

} // namespace bmsx::ClosureRecord
