#pragma once

#include <array>
#include <cstdint>

namespace bmsx {

enum class MemoryAccessKind : uint8_t {
	Word = 0,
	U8 = 1,
	U16LE = 2,
	U32LE = 3,
	ReservedBinary32 = 4,
	ReservedBinary64 = 5,
	Value = 6, // Tagged RAM load.
};

// A memory Value carries a little-endian payload and a tag byte.
inline constexpr uint32_t VALUE_MEMORY_SIZE = 8u;
inline constexpr uint32_t VALUE_MEMORY_TAG_OFFSET = 4u;

inline constexpr std::array<uint32_t, 7> MEMORY_ACCESS_KIND_BYTE_SIZES{4u, 1u, 2u, 4u, 0u, 0u, VALUE_MEMORY_SIZE};

inline constexpr std::array<uint32_t, 7> MEMORY_ACCESS_KIND_ALIGNMENT_MASKS{
	3u,
	0u,
	1u,
	3u,
	0u,
	0u,
	3u,
};

} // namespace bmsx
