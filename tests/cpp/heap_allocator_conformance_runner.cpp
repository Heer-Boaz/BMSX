#include "machine/cpu/heap_allocator.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"

#include <fstream>
#include <iostream>
#include <vector>

using namespace bmsx;

int main(int argc, char** argv) {
	if (argc != 2) return 2;
	std::ifstream input(argv[1]);
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	HeapAllocator heap(memory);
	heap.reset(DYNAMIC_RAM_BASE);
	struct Block { u32 address = 0, bytes = 0; };
	std::vector<Block> live, savedLive;
	MemorySaveState saved;
	char op;
	u32 id, n, byte;
	if (!(input >> op >> n) || op != 'N') return 2;
	live.resize(n);
	while (input >> op) {
		if (op == 'C') { saved = memory.captureSaveState(); savedLive = live; }
		else if (op == 'U') { memory.restoreSaveState(saved); live = savedLive; }
		else if (op == 'M') {
			const auto limit = RAM_BASE + heap.managementOffset();
			if (heap.setFloor(limit) || heap.allocate(PSX_MACHINE_SPEC.ramBytes, false)) return 1;
			for (const auto block : live) if (block.bytes) heap.free(block.address);
			if (heap.occupiedBytes() || !heap.setFloor(limit) || heap.allocate(8, false)
				|| !heap.setFloor(DYNAMIC_RAM_BASE) || !heap.allocate(2 * 1024 * 1024, true)) return 1;
		} else if (op == 'H') {
			u32 expected, hash = 0x811c9dc5u;
			input >> expected;
			for (const auto block : live)
				for (u32 i = 0; i < block.bytes; ++i) hash = (hash ^ memory.readRamRecordByte(block.address + i)) * 0x01000193u;
			if (hash != expected) { std::cerr << "live payloads differ\n"; return 1; }
		} else {
			input >> id;
			auto& b = live[id];
			switch (op) {
				case 'A': case 'G': case 'P': case 'T':
					input >> n;
					if (op == 'A') b.address = heap.allocate(n, true);
					else if (op == 'G') b.address = heap.resizeBacking(b.address, n);
					else if (op == 'P') {
						const auto dest = heap.reserveBacking(b.address, n);
						if (!dest) return 1;
						if (dest != b.address) {
							if (dest < b.address + b.bytes && b.address < dest + n) return 1;
							for (u32 i = 0; i < b.bytes; ++i)
								memory.writeRamRecordByte(dest + i, memory.readRamRecordByte(b.address + i));
							heap.free(b.address); b.address = dest;
						}
					}
					else heap.shrinkBacking(b.address, n);
					b.bytes = n;
					if ((b.address & 7) || b.address < heap.floorAddress()
						|| b.address + n > RAM_BASE + heap.managementOffset()) return 1;
					for (const auto& other : live) {
						if (&other != &b && other.bytes && b.address < other.address + other.bytes && other.address < b.address + n)
							return 1;
					}
					break;
				case 'I':
					input >> n >> byte;
					for (u32 i = n; i < b.bytes; ++i) memory.writeRamRecordByte(b.address + i, static_cast<u8>(byte));
					break;
				case 'W': input >> n >> byte; memory.writeRamRecordByte(b.address + n, static_cast<u8>(byte)); break;
				case 'F': heap.free(b.address); b = {}; break;
				default: return 2;
			}
		}
	}
	return input.eof() ? 0 : 2;
}
