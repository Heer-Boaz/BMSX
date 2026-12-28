#pragma once

#include "render/backend/software/gx_gpu_blocks.h"
#include "render/backend/software/gx_gpu_span_lanes.h"

#if defined(__ARM_NEON) || defined(__SSE2__)
namespace bmsx::gx_gpu_span_detail {

// Generate the two halves of one 8-pixel attribute from four accumulators.
// Step size, phase and window mask are constant for an entire span.
struct AttributeLanes {
#if defined(__ARM_NEON)
	uint32x4_t current;
	uint32x4_t advance;
	AttributeLanes(u32 start, u32 step) {
		constexpr u32 offsets[4] = {0, 1, 2, 3};
		current = vmlaq_n_u32(vdupq_n_u32(start), vld1q_u32(offsets), step);
		advance = vdupq_n_u32(step << 2u);
	}
	PixelLanes next(u32 mask) {
		const auto low = current;
		const auto high = vaddq_u32(low, advance);
		current = vaddq_u32(high, advance);
		return vandq_u16(vcombine_u16(
			vshrn_n_u32(low, GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS),
			vshrn_n_u32(high, GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS)), vdupq_n_u16(mask));
	}
#else
	__m128i low, high, advance;
	AttributeLanes(u32 start, u32 step) {
		low = _mm_setr_epi32(start, start + step, start + 2u * step, start + 3u * step);
		high = _mm_add_epi32(low, _mm_set1_epi32(step << 2u));
		advance = _mm_set1_epi32(step << 3u);
	}
	PixelLanes next(u32 mask) {
		const auto bits = _mm_set1_epi32(mask);
		const auto l = _mm_and_si128(_mm_srli_epi32(low, GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS), bits);
		const auto h = _mm_and_si128(_mm_srli_epi32(high, GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS), bits);
		low = _mm_add_epi32(low, advance);
		high = _mm_add_epi32(high, advance);
		return _mm_packs_epi32(l, h);
	}
#endif
};

template<bool Swizzled>
inline void storeBlockUV(u16* target, PixelLanes u, PixelLanes v) {
#if defined(__ARM_NEON)
	const auto x = vmovn_u16(u);
	const auto y = vmovn_u16(v);
	uint8x8x2_t bytes;
	if constexpr (Swizzled) {
		bytes.val[0] = vsli_n_u8(x, y, 4);
		bytes.val[1] = vsri_n_u8(y, x, 4);
	} else {
		bytes.val[0] = x;
		bytes.val[1] = y;
	}
	vst2_u8(reinterpret_cast<u8*>(target), bytes);
#else
	auto address = _mm_or_si128(u, _mm_slli_epi16(v, 8));
	if constexpr (Swizzled) {
		const auto outer = _mm_and_si128(address, _mm_set1_epi16(static_cast<i16>(0xf00f)));
		const auto tileX = _mm_slli_epi16(_mm_and_si128(u, _mm_set1_epi16(0xf0)), 4);
		const auto row = _mm_slli_epi16(_mm_and_si128(v, _mm_set1_epi16(0xf)), 4);
		address = _mm_or_si128(outer, _mm_or_si128(tileX, row));
	}
	_mm_store_si128(reinterpret_cast<__m128i*>(target), address);
#endif
}

inline PixelLanes blockMask(u32 bits) {
	alignas(16) static constexpr u16 lanes[] = {1, 2, 4, 8, 16, 32, 64, 128};
#if defined(__ARM_NEON)
	return vtstq_u16(vld1q_u16(lanes), vdupq_n_u16(bits));
#else
	const auto mask = _mm_load_si128(reinterpret_cast<const __m128i*>(lanes));
	return _mm_cmpeq_epi16(_mm_and_si128(mask, _mm_set1_epi16(bits)), mask);
#endif
}

// Direct writes do not visit the later blend stage. Only covered pixels
// with nonzero source words reach the destination of a textured block.
template<bool Textured>
inline void writeBlock(u16* target, PixelLanes pixels, PixelLanes keep, u16 mask, u32 drawMask) {
#if defined(__ARM_NEON)
	pixels = vorrq_u16(pixels, vdupq_n_u16(mask));
	if (Textured || drawMask) pixels = vbslq_u16(keep, vld1q_u16(target), pixels);
	vst1q_u16(target, pixels);
#else
	pixels = _mm_or_si128(pixels, _mm_set1_epi16(mask));
	if (Textured || drawMask) {
		const auto old = _mm_loadu_si128(reinterpret_cast<const __m128i*>(target));
		pixels = _mm_or_si128(_mm_and_si128(old, keep), _mm_andnot_si128(keep, pixels));
	}
	_mm_storeu_si128(reinterpret_cast<__m128i*>(target), pixels);
#endif
}

} // namespace bmsx::gx_gpu_span_detail
#endif
