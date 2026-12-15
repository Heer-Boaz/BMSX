#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "machine/execution_address_space.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"

#include <algorithm>
#include <iostream>
#include <stdexcept>
#include <utility>
#include <vector>

namespace {

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

void inspectStoredSlots(bmsx::CPU& cpu) {
	auto table = cpu.createTable(8, 16);
	auto child = cpu.createTable();
	const auto removed = bmsx::valueString(cpu.stringPool().intern("removed"));
	table.setInteger(1, bmsx::valueFloatBits(0x80000000u));
	table.setInteger(8, bmsx::valueBool(false));
	table.set(bmsx::valueTable(child.address()), bmsx::valueTable(child.address()));
	table.setStringKey(cpu.stringPool().intern("number"), bmsx::valueFloatBits(0xffc01234u));
	table.set(bmsx::valueBool(false), bmsx::valueFloatBits(0x7f800000u));
	table.set(removed, bmsx::valueInteger(17));
	table.set(removed, bmsx::valueNil());
	const auto before = table.trackedHeapBytes();
	std::vector<std::pair<bmsx::Value, bmsx::Value>> physical;
	for (size_t slot = 0; slot < table.storedSlotCount(); ++slot) {
		bmsx::Value key = bmsx::valueNil(), value = bmsx::valueNil();
		if (table.loadStoredEntry(slot, key, value)) physical.emplace_back(key, value);
	}
	std::vector<std::pair<bmsx::Value, bmsx::Value>> logical;
	bmsx::Value key = bmsx::valueNil(), value = bmsx::valueNil();
	for (table.nextEntry(key, key, value); !bmsx::isNil(key); table.nextEntry(key, key, value)) logical.emplace_back(key, value);
	require(std::is_permutation(physical.begin(), physical.end(), logical.begin(), logical.end()),
		"inspection returns the same mappings and raw value bits as next");
	require(physical.size() == 5, "empty array slots and dead hash nodes are not entries");
	require(table.trackedHeapBytes() == before, "inspection does not allocate guest storage");
	const auto last = std::pair{key, value};
	require(!table.loadStoredEntry(1, key, value), "a vacant slot returns false");
	require(std::pair{key, value} == last, "a vacant slot leaves the borrowed output untouched");

	auto sparse = cpu.createTable(65536, 0);
	sparse.setInteger(65536, bmsx::valueInteger(42));
	for (size_t slot = 0; slot < 1024; ++slot) {
		require(!sparse.loadStoredEntry(slot, key, value), "single-slot inspection does not scan ahead");
	}
	require(sparse.loadStoredEntry(sparse.storedSlotCount() - 1, key, value), "the last occupied slot can be read directly");
	require(key == bmsx::valueInteger(65536) && value == bmsx::valueInteger(42), "physical inspection preserves the Lua array key");
}

void refillArrayHashPrefix(bmsx::CPU& cpu) {
	for (int route = 0; route < 4; ++route) {
		auto table = cpu.createTable(4, 8);
		for (int key = 1; key <= 7; ++key) {
			table.set(bmsx::valueInteger(key), bmsx::valueInteger(key * 10));
		}
		const auto heapBytes = table.trackedHeapBytes();
		require(bmsx::TableRecord::length(cpu.gcHeap(), table.address()) == 7, "the numeric prefix includes values beyond array capacity");

		for (const int key : {2, 4}) {
			switch (route) {
				case 0: table.set(bmsx::valueInteger(key), bmsx::valueNil()); break;
				case 1: table.set(bmsx::valueFloat(static_cast<float>(key)), bmsx::valueNil()); break;
				case 2: table.setInteger(key, bmsx::valueNil()); break;
				case 3: require(table.setIntegerArrayKey(key, bmsx::valueNil()), "integer fast deletion reaches an array slot"); break;
			}
			const auto boundary = bmsx::TableRecord::length(cpu.gcHeap(), table.address());
			require((boundary == 0 || !bmsx::isNil(table.get(bmsx::valueInteger(boundary))))
				&& bmsx::isNil(table.get(bmsx::valueInteger(boundary + 1))), "a hole permits any valid boundary");
			require(table.getInteger(7) == bmsx::valueInteger(70), "deletion preserves the mapped hash tail");

			switch (route) {
				case 0: table.set(bmsx::valueInteger(key), bmsx::valueBool(false)); break;
				case 1: table.set(bmsx::valueFloat(static_cast<float>(key)), bmsx::valueBool(false)); break;
				case 2: table.setInteger(key, bmsx::valueBool(false)); break;
				case 3: require(table.setIntegerArrayKey(key, bmsx::valueBool(false)), "integer fast refill reaches an array slot"); break;
			}
			require(bmsx::TableRecord::length(cpu.gcHeap(), table.address()) == 7, "all setters refill through the array/hash boundary");
			require(bmsx::valueTag(table.getInteger(key)) == bmsx::ValueTag::False, "false is present in the prefix");
			require(table.trackedHeapBytes() == heapBytes, "refilling an existing array slot does not allocate storage");
		}

		table.setInteger(9, bmsx::valueInteger(90));
		const auto border = bmsx::TableRecord::length(cpu.gcHeap(), table.address());
		require(border == 7 || border == 9, "either occupied end followed by a hole is a valid border");
		table.setInteger(8, bmsx::valueInteger(80));
		require(bmsx::TableRecord::length(cpu.gcHeap(), table.address()) == 9, "filling a hash hole extends the same prefix");
	}
}

void sparseLengthAndNumericKeys(bmsx::CPU& cpu) {
	using namespace bmsx;
	auto sparse = cpu.createTable(0, 128);
	for (int bit = 30; bit >= 0; --bit) sparse.setInteger(1 << bit, valueBool(false));
	sparse.set(valueFloat(2147483648.0f), valueBool(true));
	for (auto terminal : {valueBool(false), valueNil()}) {
		sparse.setInteger(INT32_MAX, terminal);
		const auto border = TableRecord::length(cpu.gcHeap(), sparse.address());
		require(border > 0 && !isNil(sparse.getInteger(border)) &&
			(border == INT32_MAX || isNil(sparse.getInteger(border + 1))), "length selects an Integer border");
		require(valueTag(sparse.get(valueFloat(2147483648.0f))) == ValueTag::True, "the larger Float remains a distinct key");
	}
	auto table = cpu.createTable();
	for (int key = -1; key >= -1024; --key) table.setInteger(key, valueInteger(key));
	for (int key = -1; key >= -1024; --key)
		require(table.getInteger(key) == valueInteger(key), "negative Integer keys survive growth");
	table.set(valueFloatBits(0x80000000u), valueBool(true));
	require(valueTag(table.getInteger(0)) == ValueTag::True, "signed zeros name one entry");
}

} // namespace

int main() {
	try {
		bmsx::Memory memory(bmsx::MemoryInit{}, bmsx::PSX_MACHINE_SPEC.ramBytes);
		bmsx::IrqController irq(memory);
		bmsx::ExecutionAddressSpace addresses(memory);
		bmsx::CPU cpu(memory, irq, addresses);
		inspectStoredSlots(cpu);
		refillArrayHashPrefix(cpu);
		sparseLengthAndNumericKeys(cpu);
		std::cout << "Table inspection tests passed\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
