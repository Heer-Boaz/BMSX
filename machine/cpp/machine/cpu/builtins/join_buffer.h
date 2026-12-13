#pragma once

#include <algorithm>
#include <cstring>
#include <string>
#include "machine/cpu/errors.h"
#include "machine/cpu/heap/gc_heap.h"
#include "machine/memory/memory.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {
// Like luaL_Buffer's UBox, but only allocated when bytes must outlive a call
// to Lua. No references in the backing; the normal stack slot owns the box.
struct JoinBuffer {
	enum : u32 { Length = 4, Data = 8, Capacity = 12, HeaderBytes = 16 };

	static u32 append(GcHeap& heap, u32 box, std::string_view suffix, Value method, Value receiver, bool final = false) {
		if (suffix.empty()) return box;
		auto& mem = heap.memory;
		const u32 used = box ? mem.readRamRecordWord(box + Length) : 0u;
		const u32 needed = used + static_cast<u32>(suffix.size());
		const u32 required = BLUA32_STRING_RECORD_HEADER_SIZE + needed;
		if (required >= MAIN_RAM_SIZE) throw LuaOutOfMemorySignal{};
		u32 data;
		if (!box) {
			box = heap.budget.allocateRecord(HeaderBytes, true, required, Data, method, receiver);
			mem.writeRamRecordWord(box, static_cast<u32>(ValueTag::Buffer) | (u32{heap.white()} << 8));
			mem.writeRamRecordWord(box + Capacity, required);
			data = mem.readRamRecordWord(box + Data);
			heap.publishObject(box);
		} else {
			const u32 cap = mem.readRamRecordWord(box + Capacity);
			data = mem.readRamRecordWord(box + Data);
			if (required > cap) {
				const u32 size = final ? required : std::min<u32>(MAIN_RAM_SIZE, std::max(required, 2u * cap));
				const Value owner = valueFromTag(ValueTag::Buffer, box);
				const u32 next = heap.budget.reserveBacking(size, size - cap, owner, method, receiver, data);
				heap.budget.resizeRecordCharge(cap, size);
				mem.writeRamRecordPair(box + Data, next, size);
				data = next;
			}
		}
		const u32 pos = data - RAM_BASE + BLUA32_STRING_RECORD_HEADER_SIZE + used;
		std::memcpy(mem.ramData() + pos, suffix.data(), suffix.size());
		mem.invalidateRamWrite(pos, suffix.size());
		mem.writeRamRecordWord(box + Length, needed);
		return box;
	}

	static void release(GcHeap& heap, u32 box) {
		const u32 data = heap.memory.readRamRecordWord(box + Data);
		if (data) heap.budget.releaseRecord(data, heap.memory.readRamRecordWord(box + Capacity));
	}

	static StringId finish(GcHeap& heap, StringPool& strings, u32 box, std::string_view suffix) {
		append(heap, box, suffix, valueNil(), valueNil(), true);
		const u32 data = heap.memory.readRamRecordWord(box + Data);
		if (!data) return EMPTY_STRING;
		const auto id = strings.internBuffer(data, heap.memory.readRamRecordWord(box + Length),
			heap.memory.readRamRecordWord(box + Capacity), valueFromTag(ValueTag::Buffer, box));
		heap.memory.writeRamRecordPair(box + Data, 0u, 0u);
		heap.memory.writeRamRecordWord(box + Length, 0u);
		return id;
	}
};
} // namespace bmsx
