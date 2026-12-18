#pragma once

#include <array>
#include <cstdint>

namespace bmsx {

enum class MemoryAccessKind : uint8_t {
	Word = 0,
	U8 = 1,
	U16LE = 2,
	U32LE = 3,
	F32LE = 4,
	F64LE = 5,
	// Signed loads. A store of these formats is STU8 or STU16.
	I8 = 6,
	I16LE = 7,
};

inline constexpr int F64_ACCESS_EXTRA_CYCLES = 2;

inline constexpr std::array<uint32_t, 8> MEMORY_ACCESS_KIND_ALIGNMENT_MASKS{
	3u,
	0u,
	1u,
	3u,
	3u,
	3u,
	0u,
	1u,
};

} // namespace bmsx
