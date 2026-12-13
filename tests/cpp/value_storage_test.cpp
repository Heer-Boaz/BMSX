#include "machine/cpu/values/value_storage.h"
#include "machine/cpu/values/value.h"

#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <new>
#include <string_view>

namespace {
size_t allocations = 0, requestedBytes = 0, deallocations = 0;
void require(bool condition, const char* message) {
	if (!condition) { std::fprintf(stderr, "%s\n", message); std::abort(); }
}
}

void* operator new[](size_t bytes) {
	void* result = std::malloc(bytes);
	if (!result) throw std::bad_alloc();
	++allocations; requestedBytes += bytes;
	return result;
}
void operator delete[](void* pointer) noexcept { ++deallocations; std::free(pointer); }
void operator delete[](void* pointer, size_t) noexcept { ::operator delete[](pointer); }

int main(int argc, char** argv) {
	using bmsx::ValueStorage;
	using bmsx::ValueTag;
	using bmsx::Value;
	static_assert(sizeof(Value) == 8);
	for (size_t count : {0u, 1u, 2u, 3u, 8u, 127u, 1024u}) {
		const size_t before = requestedBytes;
		ValueStorage storage(count);
		require(storage.capacity() == count, "capacity is the slot count");
		require(requestedBytes - before == count * sizeof(Value), "one allocation of eight bytes per slot");
		if (count != 0) require(reinterpret_cast<uintptr_t>(storage.slots()) % alignof(Value) == 0, "slots are Value-aligned");
		for (size_t i = 0; i < count; ++i) require(storage.slots()[i] == bmsx::valueNil(), "new slots contain nil");
		const size_t allocated = allocations;
		storage.resize(count);
		require(allocations == allocated, "same capacity does not allocate");
	}
	{
		ValueStorage storage(11);
		const std::array<uint32_t, 11> words{0u, 0xffffffffu, 0x80000000u, 0x7fc00001u,
			0xffc00000u, 0x7f800000u, 0xff800000u, 1u, 0x007fffffu, 0x3f800000u, 0x4b800001u};
		for (size_t i = 0; i < words.size(); ++i) storage.slots()[i] = bmsx::valueFloatBits(words[i]);
		storage.resize(19);
		for (size_t i = 0; i < words.size(); ++i) require(storage.slots()[i] == bmsx::valueFloatBits(words[i]), "growth preserves raw payload bits and tags");
		for (size_t i = words.size(); i < 19; ++i) require(storage.slots()[i] == bmsx::valueNil(), "growth initializes new slots");
		storage.resize(3); storage.resize(13);
		for (size_t i = 0; i < 3; ++i) require(storage.slots()[i] == bmsx::valueFloatBits(words[i]), "shrinking retains the prefix");
		for (size_t i = 3; i < 13; ++i) require(storage.slots()[i] == bmsx::valueNil(), "regrowth does not resurrect truncated slots");
		const size_t allocated = allocations;
		auto* const backing = storage.slots();
		for (int i = 0; i < 10000; ++i) { storage.clear(11, 2); storage.clear(0, 0); }
		require(allocations == allocated && storage.slots() == backing, "clearing retains backing without allocation");
		storage.resize(0); storage.clear(0, 0);
		require(storage.capacity() == 0 && storage.slots() == nullptr, "empty storage owns no allocation");
	}
	{
		ValueStorage storage(17);
		std::array<Value, 32> expected{};
		uint32_t seed = 0x12345678u;
		for (int iteration = 0; iteration < 4096; ++iteration) {
			seed = seed * 1664525u + 1013904223u;
			const size_t count = (seed >> 24) % 6;
			const size_t first = (seed >> 8) % (storage.capacity() - count + 1);
			switch (seed & 3u) {
				case 0: case 1:
					for (size_t i = 0; i < count; ++i) {
						const Value value = bmsx::valueFromTag((first + i) & 1 ? ValueTag::Float : ValueTag::Integer, 0x7f800001u + static_cast<uint32_t>(iteration + i));
						storage.slots()[first + i] = value; expected[first + i] = value;
					}
					break;
				case 2:
					storage.clear(first, count);
					for (size_t i = 0; i < count; ++i) expected[first + i] = bmsx::valueNil();
					break;
				case 3: {
					const size_t next = 6 + ((seed >> 24) % 27);
					for (size_t i = std::min(next, storage.capacity()); i < 32; ++i) expected[i] = bmsx::valueNil();
					storage.resize(next); break;
				}
			}
			for (size_t i = 0; i < storage.capacity(); ++i) require(storage.slots()[i] == expected[i], "trace agrees with an independent slot model");
		}
		if (argc == 2 && std::string_view(argv[1]) == "--trace") {
			std::printf("[");
			for (size_t i = 0; i < storage.capacity(); ++i) std::printf("%s[%u,%u]", i ? "," : "", bmsx::valuePayload(storage.slots()[i]), static_cast<unsigned>(bmsx::valueTag(storage.slots()[i])));
			std::printf("]\n");
		}
	}
	require(allocations == deallocations, "all backing allocations are released");
	return 0;
}
