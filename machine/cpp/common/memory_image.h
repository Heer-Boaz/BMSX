#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <vector>

namespace bmsx {

// Non-overlapping whole memory banks: RAM, sample RAM and VRAM.
inline void copyMemoryImage(void* destination, const void* source, std::size_t bytes) {
#if defined(__ARM_ARCH_7A__) && defined(__ARM_NEON)
	// Cortex-A7: align the stores to a cache line and prefetch four lines
	// ahead as in Bionic. The Mini's GCC 10 lacks vld1q_u8_x2/vst1q_u8_x2.
	auto* out = static_cast<std::uint8_t*>(destination);
	const auto* in = static_cast<const std::uint8_t*>(source);
	const std::size_t prefix = -reinterpret_cast<std::uintptr_t>(out) & 63u;
	std::memcpy(out, in, prefix);
	out += prefix;
	in += prefix;
	bytes -= prefix;
	for (; bytes >= 64u; bytes -= 64u) {
		asm volatile(
			"vld1.8 {d0-d3}, [%1]!\n"
			"vst1.8 {d0-d3}, [%0:128]!\n"
			"pld [%1, #256]\n"
			"vld1.8 {d4-d7}, [%1]!\n"
			"vst1.8 {d4-d7}, [%0:128]!\n"
			: "+&r"(out), "+r"(in)
			:
			: "d0", "d1", "d2", "d3", "d4", "d5", "d6", "d7", "memory");
	}
	std::memcpy(out, in, bytes);
#else
	std::memcpy(destination, source, bytes);
#endif
}

// A history slot is bound to the same bank for its lifetime. Populate its
// allocation directly on first use, then stream into the resident image.
template<class T>
void captureMemoryImage(std::vector<T>& image, const T* source, std::size_t count) {
	if (image.empty()) image.assign(source, source + count);
	else copyMemoryImage(image.data(), source, count * sizeof(T));
}

} // namespace bmsx
