#include "common/endian.h"
#include "machine/cpu/values/value_slots.h"
#include "machine/memory/memory.h"
#include "machine/runtime/history/ram_history.h"
#include "spec/bmsx/model.h"

#include <array>
#include <stdexcept>

namespace {
using namespace bmsx;

void require(bool value, const char* message) {
	if (!value) throw std::runtime_error(message);
}
}

int main() {
	const std::array<u8, 8> rom{1, 2, 3, 4, 5, 6, 7, 8};
	Memory memory({rom, {}}, PSX_MACHINE_SPEC.ramBytes);
	RamHistory archive;
	RamHistory::PageMap first, second, branch;
	archive.capture(memory, nullptr, first);
	constexpr u32 code = 0x80u;
	constexpr u32 dma = 0x3ffcu;
	constexpr u32 record = 0x71f0u;
	memory.writeU32(RAM_BASE + code + 8, 7);
	writeLE32(memory.ramData() + code, 1);
	memory.writeRamRecordByte(RAM_BASE + code, 1);
	memory.writeU32(RAM_BASE + code + 4, 2);
	memory.transferDmaBlock(0, RAM_BASE + dma, 2, 4, 4, MAPPED_BUS_MASTER_DMA, MAPPED_BUS_MASTER_DMA);
	memory.writeRamRecordByte(RAM_BASE + record, 9);
	archive.capture(memory, &first, second);
	for (size_t index = 0; index < first.size(); ++index) {
		const bool written = index == code / 4096 || index == dma / 4096 || index == (dma + 4) / 4096 || index == record / 4096;
		require((first[index] != second[index]) == written, "only pages written through any path are copied");
	}
	archive.restore(memory, first);
	require(memory.readRamRecordWord(RAM_BASE + dma) == 0 && memory.readRamRecordWord(RAM_BASE + dma + 4) == 0 && memory.readRamRecordByte(RAM_BASE + record) == 0,
		"DMA and the record write are undone");
	memory.writeRamRecordWord(RAM_BASE + code, 3);
	archive.capture(memory, &first, branch);
	require(branch[dma / 4096] == first[dma / 4096], "branch shares with the installed checkpoint, not the discarded future");
	archive.restore(memory, second);
	require(memory.readRamRecordWord(RAM_BASE + code) == 1 && memory.readRamRecordWord(RAM_BASE + dma) == 0x04030201u
		&& memory.readRamRecordWord(RAM_BASE + dma + 4) == 0x08070605u && memory.readRamRecordByte(RAM_BASE + record) == 9,
		"the old future kept its independent page versions");
	memory.writeRamRecordWord(RAM_BASE + code, 4);
	archive.capture(memory, &second, second); // Reuse even if the ring has just one slot.
	archive.restore(memory, branch);
	require(memory.readRamRecordWord(RAM_BASE + code) == 3, "recycling a dirty slot did not mutate another branch");
	archive.restore(memory, second);
	require(memory.readRamRecordWord(RAM_BASE + code) == 4, "the recycled slot is independently restorable");

	constexpr u32 page = 4096u;
	constexpr u32 boundary = MAIN_RAM_SIZE - 8u * page, slots = page / sizeof(Value);
	memory.setRamBusEnd(RAM_BASE + boundary);
	archive.capture(memory, nullptr, first);
	ValueSpan privateValues(memory, RAM_BASE + boundary, slots);
	privateValues.set(0, valueFloatBits(0x80000000u));
	require(memory.readRamRecordWord(RAM_BASE + boundary) == 0x80000000u, "a private value stores its payload bits");

	constexpr u32 copy = boundary + 3u * page;
	ValueSpan copied(memory, RAM_BASE + copy, slots);
	copied.copyFrom(privateValues, 0, 0, 1);
	archive.capture(memory, &first, second);
	archive.restore(memory, first);
	require(isNil(copied.get(0)), "rewind restores the original tag");
	archive.restore(memory, second);
	require(copied.get(0) == valueFloatBits(0x80000000u), "redo restores both copied lanes");
}
