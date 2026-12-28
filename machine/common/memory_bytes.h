#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#if defined(__wasm_simd128__)
#include <wasm_simd128.h>
#else
#include <string.h>
#endif

#ifdef __cplusplus
namespace bmsx {
#endif

static inline bool bytesEqual(const void* first, const void* second, size_t bytes) {
	const uint8_t* a = (const uint8_t*)first;
	const uint8_t* b = (const uint8_t*)second;
#if defined(__wasm_simd128__)
	// Wasm has bulk copy, but no bulk compare. We only need equality,
	// not memcmp's ordering or the position of the first different byte.
	while (bytes >= 16) {
		if (wasm_v128_any_true(wasm_v128_xor(wasm_v128_load(a), wasm_v128_load(b)))) return false;
		a += 16;
		b += 16;
		bytes -= 16;
	}
	for (size_t i = 0; i < bytes; ++i) if (a[i] != b[i]) return false;
	return true;
#else
	// Two cold streams stall the Cortex-A7. Prefetch both inputs
	// four cache lines ahead; keep the short compare and tail in libc.
#if defined(__ARM_ARCH_7A__) && (defined(__GNUC__) || defined(__clang__))
	while (bytes > 256) {
		__builtin_prefetch(a + 256);
		__builtin_prefetch(b + 256);
		if (memcmp(a, b, 64) != 0) return false;
		a += 64;
		b += 64;
		bytes -= 64;
	}
#endif
	return bytes == 0 || memcmp(a, b, bytes) == 0;
#endif
}

// Non-overlapping bank images and their individual pages.
static inline void copyMemoryImage(void* destination, const void* source, size_t bytes) {
#if defined(__ARM_ARCH_7A__) && defined(__ARM_NEON)
	// Cortex-A7: align the stores to a cache line and prefetch four lines
	// ahead as in Bionic. The Mini's GCC 10 lacks vld1q_u8_x2/vst1q_u8_x2.
	uint8_t* out = (uint8_t*)destination;
	const uint8_t* in = (const uint8_t*)source;
	const size_t alignment = -(uintptr_t)out & 63u;
	const size_t prefix = bytes < alignment ? bytes : alignment;
	memcpy(out, in, prefix);
	out += prefix;
	in += prefix;
	bytes -= prefix;
	for (; bytes >= 64u; bytes -= 64u) {
		__asm__ volatile(
			"vld1.8 {d0-d3}, [%1]!\n"
			"vst1.8 {d0-d3}, [%0:128]!\n"
			"pld [%1, #256]\n"
			"vld1.8 {d4-d7}, [%1]!\n"
			"vst1.8 {d4-d7}, [%0:128]!\n"
			: "+&r"(out), "+r"(in)
			:
			: "d0", "d1", "d2", "d3", "d4", "d5", "d6", "d7", "memory");
	}
	memcpy(out, in, bytes);
#elif defined(__wasm__)
	__builtin_memcpy(destination, source, bytes);
#else
	memcpy(destination, source, bytes);
#endif
}

#ifdef __cplusplus
} // namespace bmsx
#endif
