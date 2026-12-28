#pragma once

#include "render/backend/software/gx_gpu_blocks.h"
#include "render/backend/software/gx_gpu_vram.h"

#if defined(__ARM_NEON)
#include <arm_neon.h>
#include <cstring>
#elif defined(__SSE2__)
#include <emmintrin.h>
#endif

#if defined(__ARM_NEON) || defined(__SSE2__)
namespace bmsx::gx_gpu_block_detail {

// Each dither matrix row repeated to twelve offsets, so every X phase reads
// eight consecutive ones.
struct DitherRows {
	alignas(16) u16 offsets[4][12];
};

inline constexpr DitherRows DITHER_ROWS = [] {
	DitherRows rows{};
	for (i32 y = 0; y < 4; y += 1) {
		for (i32 x = 0; x < 12; x += 1) {
			rows.offsets[y][x] = static_cast<u16>(gxGpuSoftwareDitherOffset(x, y));
		}
	}
	return rows;
}();

#if defined(__ARM_NEON)
using PixelLanes = uint16x8_t;

// Use the original Q register as VTBL's consecutive D pair. Splitting
// and rebuilding the pair with vget_low/high makes ARMv7 GCC spill it.
inline uint8x8_t lookupBytes(uint8x16_t table, uint8x8_t index) {
#if defined(__aarch64__)
	return vqtbl1_u8(table, index);
#else
	uint8x8x2_t halves;
	std::memcpy(&halves, &table, sizeof(table));
	return vtbl2_u8(halves, index);
#endif
}

// The dither offset has period four in X, so one vector serves a whole run.
inline uint16x8_t ditherLanes(i32 x, i32 y) {
	return vld1q_u16(DITHER_ROWS.offsets[y & 3] + (x & 3));
}

// Untextured: byte plus dither, >> 3, at most 31.
template<bool DitherEnabled>
inline uint16x8_t colorChannel5(uint16x8_t bytes, uint16x8_t dither) {
	if constexpr (DitherEnabled) {
		bytes = vreinterpretq_u16_u8(vqaddq_u8(vreinterpretq_u8_u16(bytes), vreinterpretq_u8_u16(dither)));
	}
	return vshrq_n_u16(bytes, 3);
}

// Keep each RGB555 word packed while blending. Red and blue occupy separate
// bytes; green straddles the byte boundary and needs a halfword operation.
template<u32 BlendMode>
inline PixelLanes blendRgb555(PixelLanes source, PixelLanes destination) {
	if constexpr (BlendMode == 0u) {
		// Subtract each channel's odd bit before halving the sum. Including
		// bit 15 cancels the mask bit in the wrapping halfword addition.
		const auto odd = vandq_u16(veorq_u16(source, destination), vdupq_n_u16(0x8421u));
		return vshrq_n_u16(vsubq_u16(vaddq_u16(source, destination), odd), 1);
	}
	const auto rb = vdupq_n_u16(0x7c1fu);
	const auto g = vdupq_n_u16(0x03e0u);
	const auto dstRB = vandq_u16(destination, rb);
	const auto dstG = vandq_u16(destination, g);
	const auto srcRB = vandq_u16(source, rb);
	const auto srcG = vandq_u16(source, g);
	if constexpr (BlendMode == 2u) {
		const auto diffRB = vqsubq_u8(vreinterpretq_u8_u16(dstRB), vreinterpretq_u8_u16(srcRB));
		return vorrq_u16(vreinterpretq_u16_u8(diffRB), vqsubq_u16(dstG, srcG));
	}
	// VSRA shifts the low bits of B into G, and those of G into R.
	// Selecting G after saturation discards both without extra masks.
	const auto rbSum = BlendMode == 3u ? vsraq_n_u16(dstRB, srcRB, 2) : vaddq_u16(dstRB, srcRB);
	const auto gSum = BlendMode == 3u ? vsraq_n_u16(dstG, srcG, 2) : vaddq_u16(dstG, srcG);
	const auto sumRB = vminq_u8(vreinterpretq_u8_u16(rbSum), vreinterpretq_u8_u16(rb));
	return vbslq_u16(g, vminq_u16(gSum, g), vreinterpretq_u16_u8(sumRB));
}

inline uint16x8_t packChannels(uint16x8_t r5, uint16x8_t g5, uint16x8_t b5) {
	return vsliq_n_u16(vsliq_n_u16(r5, g5, 5), b5, 10);
}

#else
using PixelLanes = __m128i;
inline __m128i ditherLanes(i32 x, i32 y) {
	return _mm_loadu_si128(reinterpret_cast<const __m128i*>(DITHER_ROWS.offsets[y & 3] + (x & 3)));
}

template<bool DitherEnabled>
inline __m128i colorChannel5(__m128i bytes, __m128i dither) {
	if constexpr (DitherEnabled) bytes = _mm_adds_epu8(bytes, dither);
	return _mm_srli_epi16(bytes, 3);
}

template<bool DitherEnabled>
inline __m128i modulatedChannel5(__m128i texel, __m128i vertex, __m128i dither) {
	auto product = _mm_mullo_epi16(texel, vertex);
	if constexpr (DitherEnabled) product = _mm_add_epi16(product, _mm_slli_epi16(dither, 4));
	return _mm_min_epi16(_mm_srli_epi16(product, 7), _mm_set1_epi16(31));
}

template<u32 BlendMode>
inline PixelLanes blendRgb555(PixelLanes source, PixelLanes destination) {
	if constexpr (BlendMode == 0u) {
		const auto odd = _mm_and_si128(_mm_xor_si128(source, destination), _mm_set1_epi16(static_cast<i16>(0x8421u)));
		return _mm_srli_epi16(_mm_sub_epi16(_mm_add_epi16(source, destination), odd), 1);
	}
	const auto rb = _mm_set1_epi16(0x7c1f);
	const auto g = _mm_set1_epi16(0x03e0);
	const auto dstRB = _mm_and_si128(destination, rb);
	const auto dstG = _mm_and_si128(destination, g);
	if constexpr (BlendMode == 3u) source = _mm_srli_epi16(source, 2);
	const auto srcRB = _mm_and_si128(source, BlendMode == 3u ? _mm_set1_epi16(0x1c07) : rb);
	const auto srcG = _mm_and_si128(source, BlendMode == 3u ? _mm_set1_epi16(0x00e0) : g);
	if constexpr (BlendMode == 2u) {
		return _mm_or_si128(_mm_subs_epu8(dstRB, srcRB), _mm_subs_epu16(dstG, srcG));
	}
	return _mm_or_si128(_mm_min_epu8(_mm_add_epi16(dstRB, srcRB), rb), _mm_min_epi16(_mm_add_epi16(dstG, srcG), g));
}

inline __m128i channelOf(__m128i word, int channel) {
	return _mm_and_si128(channel == 0 ? word : channel == 1 ? _mm_srli_epi16(word, 5) : _mm_srli_epi16(word, 10), _mm_set1_epi16(31));
}

inline __m128i packChannels(__m128i r, __m128i g, __m128i b) {
	return _mm_or_si128(r, _mm_or_si128(_mm_slli_epi16(g, 5), _mm_slli_epi16(b, 10)));
}
#endif

inline auto splatGain(u32 channel) {
#if defined(__ARM_NEON)
	return vdup_n_u8(channel);
#else
	return _mm_set1_epi16(channel & 255u);
#endif
}

inline PixelLanes splatWord(u16 word) {
#if defined(__ARM_NEON)
	return vdupq_n_u16(word);
#else
	return _mm_set1_epi16(word);
#endif
}

// Generate the two halves of one 8-pixel attribute from four accumulators.
// Step size, phase and window mask are constant for an entire span.
struct AttributeLanes {
#if defined(__ARM_NEON)
	uint32x4_t current;
	uint32x4_t advance;
	AttributeLanes(u32 start, u32 step) {
		alignas(16) static constexpr u32 offsets[4] = {0, 1, 2, 3};
		current = vmlaq_n_u32(vdupq_n_u32(start), vld1q_u32(offsets), step);
		advance = vdupq_n_u32(step << 2u);
	}
	PixelLanes next() {
		const auto low = current;
		const auto high = vaddq_u32(low, advance);
		current = vaddq_u32(high, advance);
		return vcombine_u16(
			vshrn_n_u32(low, GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS),
			vshrn_n_u32(high, GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS));
	}
	PixelLanes next(u32 mask) {
		return vandq_u16(next(), vdupq_n_u16(mask));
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

inline void storeBlockTile(u16* target, PixelLanes u, PixelLanes v) {
#if defined(__ARM_NEON)
	const auto x = vmovn_u16(u);
	const auto y = vmovn_u16(v);
	const uint8x8x2_t bytes = {{vsli_n_u8(x, y, 4), vsri_n_u8(y, x, 4)}};
	vst2_u8(reinterpret_cast<u8*>(target), bytes);
#else
	const auto address = _mm_or_si128(u, _mm_slli_epi16(v, 8));
	const auto outer = _mm_and_si128(address, _mm_set1_epi16(static_cast<i16>(0xf00f)));
	const auto tileX = _mm_slli_epi16(_mm_and_si128(u, _mm_set1_epi16(0xf0)), 4);
	const auto row = _mm_slli_epi16(_mm_and_si128(v, _mm_set1_epi16(0xf)), 4);
	_mm_store_si128(reinterpret_cast<__m128i*>(target), _mm_or_si128(outer, _mm_or_si128(tileX, row)));
#endif
}

// DuckStation's direct gather forms full word offsets in SIMD, including
// the horizontal page wrap. The compact overlap latch uses a 256-word pitch.
inline void storeBlockAddresses(u32* target, PixelLanes u, PixelLanes v, u32 origin, u32 pitch) {
#if defined(__ARM_NEON)
	const auto x = vandq_u16(vaddq_u16(u, vdupq_n_u16(origin)), vdupq_n_u16(GX_GPU_VRAM_X_ADDRESS_PERIOD - 1));
	vst1q_u32(target, vmlal_n_u16(vmovl_u16(vget_low_u16(x)), vget_low_u16(v), pitch));
	vst1q_u32(target + 4, vmlal_n_u16(vmovl_u16(vget_high_u16(x)), vget_high_u16(v), pitch));
#else
	const auto x = _mm_and_si128(_mm_add_epi16(u, _mm_set1_epi16(origin)), _mm_set1_epi16(GX_GPU_VRAM_X_ADDRESS_PERIOD - 1));
	const auto scale = _mm_set1_epi32((pitch << 16u) | 1u);
	_mm_store_si128(reinterpret_cast<__m128i*>(target), _mm_madd_epi16(_mm_unpacklo_epi16(x, v), scale));
	_mm_store_si128(reinterpret_cast<__m128i*>(target + 4), _mm_madd_epi16(_mm_unpackhi_epi16(x, v), scale));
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

// A nonzero texel modulated to black still writes. Test the original
// word for transparency, not the shaded result.
inline PixelLanes textureMask(PixelLanes keep, PixelLanes samples) {
#if defined(__ARM_NEON)
	return vorrq_u16(keep, vceqq_u16(samples, vdupq_n_u16(0)));
#else
	return _mm_or_si128(keep, _mm_cmpeq_epi16(samples, _mm_setzero_si128()));
#endif
}

#if defined(__ARM_NEON)
// gpu_neon multiplies byte lanes. Apply the unsigned BMSX dither at
// product precision and saturate to a byte before packing its high bits.
template<bool Dither>
inline PixelLanes modulateTexture(PixelLanes texel, uint8x8_t r, uint8x8_t g, uint8x8_t b, PixelLanes dither) {
	const auto apply = [dither](uint8x8_t channel, uint8x8_t gain) {
		const auto product = Dither ? vmlal_u8(vshlq_n_u16(dither, 4), channel, gain) : vmull_u8(channel, gain);
		return vqshrn_n_u16(product, 4);
	};
	const auto mask = vdup_n_u8(31u);
	const auto red = apply(vand_u8(vmovn_u16(texel), mask), r);
	const auto green = apply(vand_u8(vshrn_n_u16(texel, 5), mask), g);
	const auto blue = apply(vshr_n_u8(vshrn_n_u16(texel, 7), 3), b);
	const auto stp = vandq_u16(texel, vdupq_n_u16(0x8000u));
	auto pixels = vaddw_u8(stp, vshr_n_u8(red, 3));
	pixels = vmlal_u8(pixels, vand_u8(green, vdup_n_u8(0xf8u)), vdup_n_u8(4u));
	return vmlal_u8(pixels, vand_u8(blue, vdup_n_u8(0xf8u)), vdup_n_u8(128u));
}
#else
template<bool Dither>
inline PixelLanes modulateTexture(PixelLanes texel, PixelLanes r, PixelLanes g, PixelLanes b, PixelLanes dither) {
	const auto rgb = packChannels(
		modulatedChannel5<Dither>(channelOf(texel, 0), r, dither),
		modulatedChannel5<Dither>(channelOf(texel, 1), g, dither),
		modulatedChannel5<Dither>(channelOf(texel, 2), b, dither));
	return _mm_or_si128(rgb, _mm_and_si128(texel, _mm_set1_epi16(-32768)));
}
#endif

#if defined(__ARM_NEON)
// Complete an RGB555 write using the loaded destination. Palette gathers
// can overlap this load and the E6 test with the scalar CLUT lookups.
template<bool Textured, bool Blend, u32 Mode>
inline void storeBlock(u16* target, PixelLanes old, PixelLanes pixels, PixelLanes keep, PixelLanes mask) {
	if constexpr (Blend) {
		auto blended = blendRgb555<Mode>(pixels, old);
		if constexpr (Textured) {
			const auto msb = vdupq_n_u16(0x8000u);
			blended = vbslq_u16(vtstq_u16(pixels, msb), vorrq_u16(blended, msb), pixels);
		}
		pixels = blended;
	}
	pixels = vbslq_u16(keep, old, vorrq_u16(pixels, mask));
	vst1q_u16(target, pixels);
}
#endif

// Final RGB555 combiner, shared by staged blocks and consecutive sprite
// runs. STP selects the blend per textured lane. E6 applies at the write.
template<bool Textured, bool Blend, u32 Mode>
inline void writeBlock(u16* target, PixelLanes pixels, PixelLanes keep, u16 check, PixelLanes mask, u32 drawMask) {
#if defined(__ARM_NEON)
	if (Textured || Blend || check || drawMask) {
		const auto old = vld1q_u16(target);
		if (check) keep = vorrq_u16(keep, vtstq_u16(old, vdupq_n_u16(0x8000u)));
		storeBlock<Textured, Blend, Mode>(target, old, pixels, keep, mask);
	} else vst1q_u16(target, vorrq_u16(pixels, mask));
#else
	if (Textured || Blend || check || drawMask) {
		const auto old = _mm_loadu_si128(reinterpret_cast<const __m128i*>(target));
		if (check) keep = _mm_or_si128(keep, _mm_srai_epi16(old, 15));
		if constexpr (Blend) {
			auto blended = blendRgb555<Mode>(pixels, old);
			if constexpr (Textured) {
				const auto transparent = _mm_srai_epi16(pixels, 15);
				blended = _mm_or_si128(_mm_and_si128(transparent, _mm_or_si128(blended, _mm_set1_epi16(-32768))),
					_mm_andnot_si128(transparent, pixels));
			}
			pixels = blended;
		}
		pixels = _mm_or_si128(_mm_and_si128(old, keep), _mm_andnot_si128(keep, _mm_or_si128(pixels, mask)));
	} else pixels = _mm_or_si128(pixels, mask);
	_mm_storeu_si128(reinterpret_cast<__m128i*>(target), pixels);
#endif
}

} // namespace bmsx::gx_gpu_block_detail
#endif
