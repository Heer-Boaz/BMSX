#include "machine/cpu/frames/closure.h"

#include <cstring>

#include "machine/memory/memory.h"

namespace bmsx::ClosureRecord {

void initialize(Memory& memory, u32 address, u32 pc, u8 white, u32 count) {
	memory.writeRamRecordWord(address, static_cast<u32>(ValueTag::Closure) | (static_cast<u32>(white) << 8));
	memory.writeRamRecordWord(address + GC_RECORD_LINK, 0);
	memory.writeRamRecordWord(address - CLOSURE_COUNT_BEFORE, count);
	memory.writeRamRecordWord(address + CLOSURE_PC, pc);
	// Emergency collection may trace the closure before the last cell is bound.
	if (count) {
		const u32 slots = captureWordAddress(address, 0) & RAM_RECORD_WORD_MASK;
		std::memset(memory.ramData() + slots, 0, count * sizeof(u32));
		memory.invalidateRamWrite(slots, count * sizeof(u32));
	}
}

void setCaptureAddress(Memory& memory, u32 address, u32 index, u32 reference) {
	memory.writeRamRecordWord(captureWordAddress(address, index), reference);
}

} // namespace bmsx::ClosureRecord
