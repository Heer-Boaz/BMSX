#pragma once

#include "render/backend/software/gx_gpu_span_color.h"

#if defined(__ARM_NEON)
#include <arm_neon.h>
#elif defined(__SSE2__)
#include <emmintrin.h>
#endif

#if defined(__ARM_NEON) || defined(__SSE2__)
namespace bmsx::gx_gpu_span_detail {

inline constexpr i32 SPAN_PIXELS = 8;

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
// Vertex color bytes for eight consecutive pixels.
template<bool InterpolatesColor>
struct ColorLanes {
	uint32x4_t fixedLanes[3];
	uint32x4_t advance[3];
	uint16x8_t flat[3];

	explicit ColorLanes(const GxGpuSoftwareColorSpan& span) {
		const u32 fixed[3] = {span.rFixed, span.gFixed, span.bFixed};
		const u32 step[3] = {span.rStep, span.gStep, span.bStep};
		if constexpr (InterpolatesColor) {
			alignas(16) static constexpr u32 laneIndex[4] = {0u, 1u, 2u, 3u};
			const uint32x4_t lanes = vld1q_u32(laneIndex);
			for (int channel = 0; channel < 3; channel += 1) {
				fixedLanes[channel] = vmlaq_n_u32(vdupq_n_u32(fixed[channel]), lanes, step[channel]);
				advance[channel] = vdupq_n_u32(step[channel] * 4u);
			}
		} else {
			for (int channel = 0; channel < 3; channel += 1) {
				flat[channel] = vdupq_n_u16(static_cast<u16>(colorByte(fixed[channel])));
			}
		}
	}

	// Wraps rather than clamps, exactly as the scalar byte extraction.
	uint16x8_t next(int channel) {
		if constexpr (InterpolatesColor) {
			const auto low = fixedLanes[channel];
			const auto high = vaddq_u32(low, advance[channel]);
			fixedLanes[channel] = vaddq_u32(high, advance[channel]);
			return vandq_u16(vcombine_u16(
				vshrn_n_u32(low, GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS),
				vshrn_n_u32(high, GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS)), vdupq_n_u16(0xffu));
		} else {
			return flat[channel];
		}
	}
};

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

// Apply the dither at product precision so modulation needs only one shift.
template<bool DitherEnabled>
inline uint16x8_t modulatedChannel5(uint16x8_t texture5, uint16x8_t vertex8, uint16x8_t dither) {
	const auto product = DitherEnabled ? vmlaq_u16(vshlq_n_u16(dither, 4), texture5, vertex8) : vmulq_u16(texture5, vertex8);
	return vminq_u16(vshrq_n_u16(product, 7), vdupq_n_u16(31u));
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
	if constexpr (BlendMode == 3u) source = vshrq_n_u16(source, 2);
	const auto srcRB = vandq_u16(source, BlendMode == 3u ? vdupq_n_u16(0x1c07u) : rb);
	const auto srcG = vandq_u16(source, BlendMode == 3u ? vdupq_n_u16(0x00e0u) : g);
	if constexpr (BlendMode == 2u) {
		const auto diffRB = vqsubq_u8(vreinterpretq_u8_u16(dstRB), vreinterpretq_u8_u16(srcRB));
		return vorrq_u16(vreinterpretq_u16_u8(diffRB), vqsubq_u16(dstG, srcG));
	}
	const auto sumRB = vminq_u8(vreinterpretq_u8_u16(vaddq_u16(dstRB, srcRB)), vreinterpretq_u8_u16(rb));
	return vorrq_u16(vreinterpretq_u16_u8(sumRB), vminq_u16(vaddq_u16(dstG, srcG), g));
}

inline uint16x8_t channelOf(uint16x8_t word, int channel) {
	const uint16x8_t mask = vdupq_n_u16(0x1fu);
	return channel == 0 ? vandq_u16(word, mask)
		: channel == 1 ? vandq_u16(vshrq_n_u16(word, 5), mask)
		: vandq_u16(vshrq_n_u16(word, 10), mask);
}

inline uint16x8_t packChannels(uint16x8_t r5, uint16x8_t g5, uint16x8_t b5) {
	return vsliq_n_u16(vsliq_n_u16(r5, g5, 5), b5, 10);
}

#else
using PixelLanes = __m128i;
// SSE2 supplies eight 16-bit colour lanes. Interpolation stays in 32-bit
// lanes until byte extraction so the fixed accumulators wrap before packing.
template<bool InterpolatesColor>
struct ColorLanes {
	__m128i low[3], high[3], advance[3], flat[3];
	explicit ColorLanes(const GxGpuSoftwareColorSpan& span) {
		const u32 fixed[] = {span.rFixed, span.gFixed, span.bFixed};
		const u32 step[] = {span.rStep, span.gStep, span.bStep};
		for (int c = 0; c < 3; ++c) {
			if constexpr (InterpolatesColor) {
				low[c] = _mm_setr_epi32(fixed[c], fixed[c] + step[c], fixed[c] + 2u * step[c], fixed[c] + 3u * step[c]);
				high[c] = _mm_add_epi32(low[c], _mm_set1_epi32(4u * step[c]));
				advance[c] = _mm_set1_epi32(8u * step[c]);
			} else flat[c] = _mm_set1_epi16(colorByte(fixed[c]));
		}
	}

	__m128i next(int c) {
		if constexpr (!InterpolatesColor) return flat[c];
		const auto mask = _mm_set1_epi32(255);
		const auto l = _mm_and_si128(_mm_srli_epi32(low[c], GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS), mask);
		const auto h = _mm_and_si128(_mm_srli_epi32(high[c], GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS), mask);
		low[c] = _mm_add_epi32(low[c], advance[c]);
		high[c] = _mm_add_epi32(high[c], advance[c]);
		return _mm_packs_epi32(l, h);
	}
};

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

inline void storeColorLanes(u16* target, PixelLanes output, PixelLanes destination, bool checkMaskBit, bool setMaskBit) {
#if defined(__ARM_NEON)
	if (setMaskBit) output = vorrq_u16(output, vdupq_n_u16(0x8000u));
	if (checkMaskBit) output = vbslq_u16(vtstq_u16(destination, vdupq_n_u16(0x8000u)), destination, output);
	vst1q_u16(target, output);
#else
	if (setMaskBit) output = _mm_or_si128(output, _mm_set1_epi16(-32768));
	if (checkMaskBit) {
		const auto keep = _mm_srai_epi16(destination, 15);
		output = _mm_or_si128(_mm_and_si128(keep, destination), _mm_andnot_si128(keep, output));
	}
	_mm_storeu_si128(reinterpret_cast<__m128i*>(target), output);
#endif
}

// True when none of the eight texels is the transparent word.
inline bool allTexelsOpaque(PixelLanes sample) {
#if defined(__ARM_NEON)
	return vget_lane_u64(vreinterpret_u64_u8(vmovn_u16(vceqq_u16(sample, vdupq_n_u16(0)))), 0) == 0u;
#else
	return _mm_movemask_epi8(_mm_cmpeq_epi16(sample, _mm_setzero_si128())) == 0;
#endif
}

// Eight opaque texels on unprotected destinations: every word is replaced, so
// the destination is never read.
inline void storeOpaqueTexturedLanes(u16* target, PixelLanes sample, PixelLanes color, bool setMaskBit) {
#if defined(__ARM_NEON)
	vst1q_u16(target, vorrq_u16(color, setMaskBit ? vdupq_n_u16(0x8000) : vandq_u16(sample, vdupq_n_u16(0x8000))));
#else
	const auto mask = _mm_set1_epi16(-32768);
	_mm_storeu_si128(reinterpret_cast<__m128i*>(target), _mm_or_si128(color, setMaskBit ? mask : _mm_and_si128(sample, mask)));
#endif
}

inline void storeTexturedLanes(u16* target, PixelLanes sample, PixelLanes color, PixelLanes destination, bool checkMaskBit, bool setMaskBit) {
#if defined(__ARM_NEON)
	const auto output = vorrq_u16(color, setMaskBit ? vdupq_n_u16(0x8000) : vandq_u16(sample, vdupq_n_u16(0x8000)));
	auto keep = vceqq_u16(sample, vdupq_n_u16(0));
	if (checkMaskBit) keep = vorrq_u16(keep, vtstq_u16(destination, vdupq_n_u16(0x8000)));
	vst1q_u16(target, vbslq_u16(keep, destination, output));
#else
	const auto mask = _mm_set1_epi16(-32768);
	const auto output = _mm_or_si128(color, setMaskBit ? mask : _mm_and_si128(sample, mask));
	auto keep = _mm_cmpeq_epi16(sample, _mm_setzero_si128());
	if (checkMaskBit) keep = _mm_or_si128(keep, _mm_srai_epi16(destination, 15));
	_mm_storeu_si128(reinterpret_cast<__m128i*>(target),
		_mm_or_si128(_mm_and_si128(keep, destination), _mm_andnot_si128(keep, output)));
#endif
}

} // namespace bmsx::gx_gpu_span_detail
#endif
