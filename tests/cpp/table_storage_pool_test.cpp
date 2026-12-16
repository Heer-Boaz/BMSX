#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "machine/execution_address_space.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"

#include <array>
#include <iostream>
#include <stdexcept>
#include <string>

namespace {
void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

void denseArrayPreservesPrefix(bmsx::CPU& cpu) {
	using namespace bmsx;
	auto table = cpu.createTable(1, 0);
	table.setInteger(1, valueBool(false));
	table.setInteger(2, valueInteger(0x12345678));
	table.setInteger(3, valueBool(true));
	require(valueTag(table.getInteger(1)) == ValueTag::False && table.getInteger(2) == valueInteger(0x12345678)
		&& valueTag(table.getInteger(3)) == ValueTag::True && isNil(table.getInteger(4)), "grow preserves and initializes typed slots");
	table.clear();
}

void partialBandDensity(bmsx::CPU& cpu) {
	using namespace bmsx;
	for (bool extra : {false, true}) {
		auto table = cpu.createTable(16383, 0);
		for (int key = 1; key <= 4097; ++key) table.setInteger(key, valueInteger(0));
		for (int key = 8193; key <= 16381; key += 2) table.setInteger(key, valueBool(false));
		if (extra) table.setInteger(16383, valueBool(true));
		table.setInteger(32769, valueInteger(73));
		require(valueTag(table.getInteger(16381)) == ValueTag::False && table.getInteger(32769) == valueInteger(73),
			"the sparse tail survives either partition");
		table.clear();
	}
}

void mixedGrowthKeepsUnchangedStorage(bmsx::CPU& cpu) {
	using namespace bmsx;
	// Fill both parts so that the next integer key rehashes: the hash keeps the
	// same two negative keys, so its storage must not be reallocated.
	auto table = cpu.createTable(1, 1);
	table.setInteger(1, valueBool(false));
	table.setInteger(-1, valueInteger(41));
	table.setInteger(-2, valueInteger(43));
	const u32 hash = table.hashAddress();
	table.setInteger(2, valueInteger(42));
	require(table.hashAddress() == hash && table.getInteger(-1) == valueInteger(41) && table.getInteger(-2) == valueInteger(43),
		"growing the array leaves the unchanged bucket layout in place");
	const u32 array = table.arrayAddress();
	table.setInteger(-3, valueBool(true));
	require(table.hashAddress() != hash && table.arrayAddress() == array
		&& valueTag(table.getInteger(1)) == ValueTag::False && table.getInteger(2) == valueInteger(42),
		"rebuilding the hash leaves typed array storage in place");
	table.clear();
}

void firstIntegerPlacement(bmsx::CPU& cpu) {
	using namespace bmsx;
	for (int key : {1, 2, 2147483647}) {
		auto table = cpu.createTable();
		table.setInteger(key, valueBool(false));
		require(valueTag(table.getInteger(key)) == ValueTag::False, "the first integer key is stored wherever it lands");
	}
}

void partialArrayDensity(bmsx::CPU& cpu) {
	using namespace bmsx;
	for (int added : {16, 17}) {
		auto table = cpu.createTable(13, 0);
		for (int key : {1, 2, 3, 4, 5, 9, 10, 13}) table.setInteger(key, valueBool(false));
		table.setInteger(added, valueInteger(41));
		for (int key : {1, 2, 3, 4, 5, 9, 10, 13}) require(valueTag(table.getInteger(key)) == ValueTag::False,
			"repartitioning preserves each false entry of the partial band");
		require(table.getInteger(added) == valueInteger(41), "the triggering key remains reachable");
	}
}

void fullByteChainsWidenOnRehash(bmsx::CPU& cpu) {
	using namespace bmsx;
	auto source = cpu.createTable(0, 128);
	for (i32 key = 1; key <= 128; ++key) source.setInteger(-key, valueInteger(key));
	auto copy = source.copyOwn();
	copy.setInteger(-129, valueBool(true));
	require(source.hashSlots() == 128 && copy.hashSlots() == 256, "growth crosses the signed byte index boundary");
	for (i32 key = 1; key <= 128; ++key)
		require(source.getInteger(-key) == valueInteger(key) && copy.getInteger(-key) == valueInteger(key),
			"widened collision chains retain every mapping");
	require(isNil(source.getInteger(-129)) && valueTag(copy.getInteger(-129)) == ValueTag::True, "growth leaves the source alone");
	source.clear();
	copy.clear();
}

void tableSlotWritesMarkTheirHistoryPage(bmsx::CPU& cpu) {
	using namespace bmsx;
	constexpr u32 capacity = 2 * HISTORY_PAGE_BYTE_SIZE / sizeof(Value);
	auto table = cpu.createTable(capacity, 0);
	table.setInteger(1, valueInteger(7));
	const u32 word = table.arrayAddress() & RAM_RECORD_WORD_MASK;
	const u32 wordPage = word >> HISTORY_PAGE_BYTE_SHIFT;
	const u32 lastPage = (word + (capacity - 1) * sizeof(Value)) >> HISTORY_PAGE_BYTE_SHIFT;
	auto& watches = cpu.memory().ramHistoryPages();
	watches.armHistoryWrites();
	table.setInteger(1, valueBool(false));
	require(watches.historyPageDirty(wordPage, wordPage + 1) && !watches.historyPageDirty(lastPage, lastPage + 1),
		"changing one table value dirties its page, not the untouched tail");
	watches.disarmHistoryWrites();
	table.clear();
}

void rebuildingHashMarksAllDestinationPages(bmsx::CPU& cpu) {
	using namespace bmsx;
	constexpr i32 capacity = 1024;
	auto table = cpu.createTable(capacity * 4, capacity);
	for (i32 i = 1; i <= 4 * capacity; ++i) table.setInteger(i, valueInteger(i));
	const u32 array = table.arrayAddress();
	const u32 middlePage = ((array & RAM_RECORD_WORD_MASK) + 2 * HISTORY_PAGE_BYTE_SIZE) >> HISTORY_PAGE_BYTE_SHIFT;
	for (i32 i = 1; i <= capacity; ++i) table.setInteger(-i, valueInteger(i));
	const u32 oldStorage = table.hashAddress();
	auto& watches = cpu.memory().ramHistoryPages();
	watches.armHistoryWrites();
	table.setInteger(-capacity - 1, valueBool(false));
	require(table.hashAddress() != oldStorage && table.hashSlots() > capacity, "the insertion replaces the full hash");
	require(table.arrayAddress() == array && !watches.historyPageDirty(middlePage, middlePage + 1),
		"rehashing does not write the retained array payload");
	const u32 begin = table.hashAddress() & RAM_RECORD_WORD_MASK;
	const u32 end = begin + TableRecord::storageBytes(0, table.hashSlots());
	for (u32 page = begin >> HISTORY_PAGE_BYTE_SHIFT; page <= (end - 1u) >> HISTORY_PAGE_BYTE_SHIFT; ++page)
		require(watches.historyPageDirty(page, page + 1), "rebuilding marks the full destination for rewind");
	watches.disarmHistoryWrites();
	for (i32 i = 1; i <= capacity; ++i)
		require(table.getInteger(-i) == valueInteger(i), "reinserted hash entries remain reachable through collisions");
	require(valueTag(table.getInteger(-capacity - 1)) == ValueTag::False, "the triggering assignment remains present");
	table.clear();
}

void hashBudgetFollowsReservedSlots(bmsx::CPU& cpu) {
	using namespace bmsx;
	std::array<i32, 16> keys{};
	u32 assigned = 0u;
	i32 collision = 0;
	for (i32 id = -1; assigned != keys.size() || collision == 0; --id) {
		const auto home = hashCanonicalTableKey(valueInteger(id)) & (keys.size() - 1u);
		if (keys[home] == 0u) { keys[home] = id; ++assigned; }
		else if (home == 0u) collision = id;
	}
	auto spare = cpu.createTable(0, 16), tombstones = cpu.createTable(0, 16);
	for (auto key : keys) tombstones.setInteger(key, valueInteger(17));
	for (size_t i = 2; i < keys.size(); ++i) tombstones.setInteger(keys[i], valueNil());
	for (size_t i = 0; i < 2; ++i) spare.setInteger(keys[i], valueInteger(17));
	const auto used = cpu.luaHeap().usedBytes();
	const auto before = tombstones.hashAddress();
	tombstones.setInteger(collision, valueInteger(23));
	spare.setInteger(collision, valueInteger(23));
	require(tombstones.hashAddress() != before && tombstones.hashSlots() == 4u && spare.hashSlots() == 16u,
		"a tombstone rebuild chooses a smaller hash reservation");
	require(cpu.luaHeap().usedBytes() == used - 12u * HASH_NODE_BYTES && tombstones.arrayCapacity() == spare.arrayCapacity(),
		"rebuild releases the discarded slots but keeps the array range");
	for (auto key : {keys[0], keys[1], collision})
		require(tombstones.getInteger(key) == spare.getInteger(key), "both physical layouts retain the same mappings");
	tombstones.clear(); spare.clear();

	const auto logical = cpu.luaHeap().usedBytes();
	auto table = cpu.createTable(0, 3);
	const u32 backing = table.hashAddress();
	require(backing == table.address() + TableRecord::HEADER_BYTES
		&& table.trackedHeapBytes() == cpu.heapAllocator().allocationBytes(table.address() - GC_OBJECT_PREFIX),
		"a small named record owns its nodes in the header allocation");
	for (size_t i = 0; i < 4; ++i) table.setInteger(keys[i], valueInteger(29));
	require(table.hashSlots() == 4u && table.hashAddress() == backing && cpu.luaHeap().usedBytes() == logical + TableRecord::HEADER_BYTES + 4u * HASH_NODE_BYTES,
		"a three-slot request reserves and pays for all four slots");
	table.setInteger(keys[0], valueNil());
	require(cpu.luaHeap().usedBytes() == logical + TableRecord::HEADER_BYTES + 4u * HASH_NODE_BYTES, "removal does not release reserved storage");
	table.setInteger(keys[0], valueInteger(29));
	table.setInteger(keys[4], valueInteger(30));
	require(table.hashAddress() != backing && table.getInteger(keys[0]) == valueInteger(29)
		&& table.getInteger(keys[4]) == valueInteger(30), "hash growth moves the inline nodes before retiring them");
	table.clear();
	require(cpu.luaHeap().usedBytes() == logical + TableRecord::HEADER_BYTES, "clear releases the expanded hash once");
}

void reservedHashSurvivesDeletionAndRestore(bmsx::CPU& cpu) {
	using namespace bmsx;
	std::array<i32, 4> keys{};
	u32 assigned = 0u;
	for (i32 id = -1; assigned != keys.size(); --id) {
		const auto home = hashCanonicalTableKey(valueInteger(id)) & (keys.size() - 1u);
		if (keys[home] == 0) { keys[home] = id; ++assigned; }
	}
	auto table = cpu.createTable();
	for (auto key : keys) table.setInteger(key, valueInteger(13));
	const u32 backing = table.hashAddress();
	const auto home = hashCanonicalTableKey(valueInteger(1)) & (keys.size() - 1u);
	table.setInteger(keys[home], valueNil());
	table.setInteger(keys[(home + 1u) & (keys.size() - 1u)], valueNil());
	const auto used = cpu.luaHeap().usedBytes();
	const auto saved = cpu.memory().captureSaveState();
	for (bool replay : {false, true}) {
		if (replay) cpu.memory().restoreSaveState(saved);
		for (int step = 0; step < 16; ++step) {
			table.setInteger(1, valueInteger(29));
			require(table.hashAddress() == backing && table.arrayCapacity() == 0 && table.hashSlots() == 4
				&& table.getInteger(1) == valueInteger(29), "refill reuses its home and keeps the array range");
			table.setInteger(1, valueNil());
			require(cpu.luaHeap().usedBytes() == used, "inserts and deletes in existing slots leave the charge unchanged");
		}
	}
	table.clear();
}

void mixedArrayMigrationPreservesRawValues(bmsx::CPU& cpu) {
	using namespace bmsx;
	auto table = cpu.createTable(4, 0);
	const Value prefix = valueFloatBits(0x7fc12345u), tail = valueFloatBits(0xffc23456u);
	table.setInteger(1, valueBool(false));
	table.setInteger(3, prefix);
	table.setInteger(4, valueBool(true));
	// These negative keys share their home in both the two- and four-node hash.
	table.setInteger(-1, valueInteger(11));
	table.setInteger(-3, valueInteger(33));
	table.setInteger(5, valueInteger(50));
	table.setInteger(6, valueInteger(60));
	table.setInteger(7, tail);
	require(valueTag(table.getInteger(1)) == ValueTag::False && isNil(table.getInteger(2))
		&& table.getInteger(3) == prefix && valueTag(table.getInteger(4)) == ValueTag::True
		&& table.getInteger(5) == valueInteger(50) && table.getInteger(6) == valueInteger(60)
		&& table.getInteger(7) == tail && isNil(table.getInteger(8))
		&& table.getInteger(-1) == valueInteger(11) && table.getInteger(-3) == valueInteger(33),
		"growth preserves the sparse raw prefix and reclassifies the former hash tail");
	table.setInteger(5, valueNil());
	table.setInteger(6, valueNil());
	table.setInteger(16, valueInteger(22));
	require(valueTag(table.getInteger(1)) == ValueTag::False && isNil(table.getInteger(2))
		&& table.getInteger(3) == prefix && valueTag(table.getInteger(4)) == ValueTag::True
		&& isNil(table.getInteger(5)) && isNil(table.getInteger(6)) && table.getInteger(7) == tail
		&& table.getInteger(-1) == valueInteger(11) && table.getInteger(-3) == valueInteger(33)
		&& table.getInteger(16) == valueInteger(22),
		"shrink preserves the sparse raw prefix and reinserts overflow without losing colliding keys");
	table.clear();
}
}

int main() {
	using namespace bmsx;
	try {
		Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
		IrqController irq(memory);
		ExecutionAddressSpace addresses(memory);
		CPU cpu(memory, irq, addresses);
		denseArrayPreservesPrefix(cpu);
		partialBandDensity(cpu);
		fullByteChainsWidenOnRehash(cpu);
		mixedGrowthKeepsUnchangedStorage(cpu);
		firstIntegerPlacement(cpu);
		partialArrayDensity(cpu);
		tableSlotWritesMarkTheirHistoryPage(cpu);
		rebuildingHashMarksAllDestinationPages(cpu);
		hashBudgetFollowsReservedSlots(cpu);
		reservedHashSurvivesDeletionAndRestore(cpu);
		mixedArrayMigrationPreservesRawValues(cpu);
		const auto key = cpu.stringPool().intern("retired");
		const auto before = std::pair{cpu.luaHeap().usedBytes(), cpu.luaHeap().collectionTarget()};
		const auto& arena = cpu.heapAllocator();
		const u32 physicalBefore = arena.occupiedBytes();
		auto first = cpu.createTable(3, 4);

		const u32 bodyAddress = first.arrayAddress();
		const u32 firstHeader = arena.allocationBytes(first.address() - GC_OBJECT_PREFIX);
		first.setInteger(3, valueInteger(99));
		require(memory.readRamRecordWord(bodyAddress + 2 * sizeof(Value) + VALUE_LOW_WORD_BYTE_OFFSET) == 99u, "array payload lives in guest RAM");
		memory.writeRamRecordWord(bodyAddress + 2 * sizeof(Value) + VALUE_LOW_WORD_BYTE_OFFSET, 11u);
		require(first.getInteger(3) == valueInteger(11), "table reads consume the physical bytes");
		require(bodyAddress == first.address() + TableRecord::HEADER_BYTES
			&& arena.occupiedBytes() == physicalBefore + firstHeader + arena.allocationBytes(first.hashAddress()),
			"the table and its small array share one allocation");
		first.setStringKey(key, valueBool(false));
		first.clear();
		require(cpu.luaHeap().usedBytes() == before.first + 32,
			"cleared tables retain only the table header charge");
		const u32 clearedHeader = arena.allocationBytes(first.address() - GC_OBJECT_PREFIX);
		require(arena.occupiedBytes() == physicalBefore + clearedHeader && clearedHeader < firstHeader
			&& arena.issuedObjectStart(first.address() - GC_OBJECT_PREFIX - RAM_BASE),
			"clearing retires the inline slots without losing object identity");
		auto second = cpu.createTable(2, 4);
		const u32 secondHeader = arena.allocationBytes(second.address() - GC_OBJECT_PREFIX);
		require(second.trackedHeapBytes() == secondHeader + arena.allocationBytes(second.hashAddress()),
			"physical accounting uses the newly owned chunks");
		for (int index = 1; index <= 2; ++index)
			require(isNil(second.getInteger(index)), "new array slots are initialized to nil");
		require(isNil(second.getStringKey(key)), "new hash storage does not expose retired keys or values");
		second.setStringKey(key, valueInteger(73));
		for (int index = 1; index <= 300; ++index) second.setInteger(index, valueInteger(index));
		for (int index = 1; index <= 300; ++index)
			require(second.getInteger(index) == valueInteger(index), "repeated backing growth preserves entries");
		require(second.getStringKey(key) == valueInteger(73), "mixed array/hash growth preserves the hash entry");
		require(second.arrayAddress() != second.address() + TableRecord::HEADER_BYTES
			&& arena.issuedObjectStart(second.address() - GC_OBJECT_PREFIX - RAM_BASE)
			&& second.trackedHeapBytes() == clearedHeader + arena.allocationBytes(second.hashAddress()) + arena.allocationBytes(second.arrayAddress()),
			"growth separates only the array and keeps its owner");
		second.clear();
		first.clear();
		require(cpu.luaHeap().usedBytes() == before.first + 64,
			"empty tables keep only their canonical headers, and release both bodies");
		require(arena.occupiedBytes() == physicalBefore + 2 * clearedHeader, "only the two physical headers remain");
		require(cpu.luaHeap().collectionTarget() == before.second,
			"recycling does not reschedule guest collection");
		std::cout << "Table guest storage tests passed\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
