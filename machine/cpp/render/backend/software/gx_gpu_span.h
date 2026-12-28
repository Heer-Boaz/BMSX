#pragma once

#include "common/primitives.h"
#include "render/backend/gx_gpu_render_rules.h"
#include "render/backend/software/gx_gpu_state.h"
#include "render/backend/software/gx_gpu_vram.h"

#include "render/backend/software/gx_gpu_span_lanes.h"

namespace bmsx {

namespace gx_gpu_span_detail {

template<bool InterpolatesColor, bool DitherEnabled, bool BlendEnabled>
inline void writeColorScalar(GxGpuSoftwareState& software, i32 x, i32 y, i32 count, GxGpuSoftwareColorSpan& span) {
	for (i32 end = x + count; x < end; x += 1) {
		gxGpuSoftwareWriteRenderVramPixel(software, x, y,
			colorByte(span.rFixed), colorByte(span.gFixed), colorByte(span.bFixed),
			DitherEnabled, BlendEnabled, span.blendMode, span.checkMaskBit, span.setMaskBit);
		advanceColors<InterpolatesColor>(span, 1u);
	}
}

template<bool RawTextureEnabled, bool SemiTransparencyEnabled, bool InterpolatesColor, bool DitherEnabled, typename Sampler>
inline void writeTexturedScalar(GxGpuSoftwareState& software, i32 x, i32 y, i32 count, GxGpuSoftwareColorSpan& span, Sampler& sampler) {
	for (i32 end = x + count; x < end; x += 1) {
		gxGpuSoftwareWriteTexturedVramPixel<RawTextureEnabled, SemiTransparencyEnabled>(software, x, y,
			colorByte(span.rFixed), colorByte(span.gFixed), colorByte(span.bFixed), sampler(),
			DitherEnabled, span.blendMode, span.checkMaskBit, span.setMaskBit);
		advanceColors<InterpolatesColor>(span, 1u);
	}
}

#if defined(__ARM_NEON) || defined(__SSE2__)

template<bool InterpolatesColor, bool DitherEnabled, bool BlendEnabled, u32 BlendMode>
inline void writeColorVectors(GxGpuSoftwareState& software, i32 x, i32 y, i32 vectorPixels, GxGpuSoftwareColorSpan& span) {
	u16* target = software.vram.data() + gxGpuSoftwareVramIndex(software, x, y);
	const auto dither = ditherLanes(x, y);
	ColorLanes<InterpolatesColor> colors(span);
	const bool readsDestination = BlendEnabled || span.checkMaskBit;
	for (i32 done = 0; done < vectorPixels; done += SPAN_PIXELS) {
		auto output = packChannels(
			colorChannel5<DitherEnabled>(colors.next(0), dither),
			colorChannel5<DitherEnabled>(colors.next(1), dither),
			colorChannel5<DitherEnabled>(colors.next(2), dither));
#if defined(__ARM_NEON)
		const auto destination = readsDestination ? vld1q_u16(target + done) : vdupq_n_u16(0);
#else
		const auto destination = readsDestination ? _mm_loadu_si128(reinterpret_cast<const __m128i*>(target + done)) : _mm_setzero_si128();
#endif
		if constexpr (BlendEnabled) output = blendRgb555<BlendMode>(output, destination);
		storeColorLanes(target + done, output, destination, span.checkMaskBit, span.setMaskBit);
	}
	advanceColors<InterpolatesColor>(span, static_cast<u32>(vectorPixels));
}

// Texels come from the caller's sampler, eight per vector: its fetch8() when it
// has one, otherwise eight exact scalar fetches. Everything after runs per lane.
template<bool RawTextureEnabled, bool SemiTransparencyEnabled, bool InterpolatesColor, bool DitherEnabled, u32 BlendMode, typename Sampler>
inline void writeTexturedVectors(GxGpuSoftwareState& software, i32 x, i32 y, i32 vectorPixels, GxGpuSoftwareColorSpan& span, Sampler& sampler) {
	u16* target = software.vram.data() + gxGpuSoftwareVramIndex(software, x, y);
	const auto dither = ditherLanes(x, y);
	ColorLanes<InterpolatesColor> colors(span);
	alignas(16) u16 samples[SPAN_PIXELS];
	for (i32 done = 0; done < vectorPixels; done += SPAN_PIXELS) {
		PixelLanes sample;
		if constexpr (requires { sampler.fetch8(); }) {
			sample = sampler.fetch8();
		} else {
			for (i32 lane = 0; lane < SPAN_PIXELS; lane += 1) {
				samples[lane] = static_cast<u16>(sampler());
			}
#if defined(__ARM_NEON)
			sample = vld1q_u16(samples);
#else
			sample = _mm_load_si128(reinterpret_cast<const __m128i*>(samples));
#endif
		}
		auto color = sample;
		if constexpr (!RawTextureEnabled) {
			color = packChannels(
				modulatedChannel5<DitherEnabled>(channelOf(sample, 0), colors.next(0), dither),
				modulatedChannel5<DitherEnabled>(channelOf(sample, 1), colors.next(1), dither),
				modulatedChannel5<DitherEnabled>(channelOf(sample, 2), colors.next(2), dither));
		}
		if constexpr (!SemiTransparencyEnabled && requires { sampler.fetch8(); }) {
			// The common sprite vector. Loading a destination row the primitive
			// has not touched before is a cache miss the result does not need.
			// Only samplers with a vector fetch take it: the affine samplers
			// measured slower without the load on the Cortex-A7 (raw textured
			// quads 21 -> 34 ms per saturated frame).
			if (!span.checkMaskBit && allTexelsOpaque(sample)) {
				storeOpaqueTexturedLanes(target + done, sample, color, span.setMaskBit);
				continue;
			}
		}
#if defined(__ARM_NEON)
		const auto destination = vld1q_u16(target + done);
#else
		const auto destination = _mm_loadu_si128(reinterpret_cast<const __m128i*>(target + done));
#endif
		if constexpr (SemiTransparencyEnabled) {
			const auto blended = blendRgb555<BlendMode>(color, destination);
#if defined(__ARM_NEON)
			color = vbslq_u16(vtstq_u16(sample, vdupq_n_u16(0x8000)), blended, color);
#else
			const auto semi = _mm_srai_epi16(sample, 15);
			color = _mm_or_si128(_mm_and_si128(semi, blended), _mm_andnot_si128(semi, color));
#endif
		}
		// Transparent texels and protected destinations retain their old word.
		storeTexturedLanes(target + done, sample, color, destination, span.checkMaskBit, span.setMaskBit);
	}
	advanceColors<InterpolatesColor>(span, static_cast<u32>(vectorPixels));
}

template<typename Write>
inline void dispatchBlendMode(u32 blendMode, Write&& write) {
	switch (blendMode) {
		case 0u: write.template operator()<0u>(); return;
		case 1u: write.template operator()<1u>(); return;
		case 2u: write.template operator()<2u>(); return;
		default: write.template operator()<3u>(); return;
	}
}

#endif

} // namespace gx_gpu_span_detail

// The drawing area has already clipped each span to a single VRAM row.
template<bool InterpolatesColor, bool DitherEnabled, bool BlendEnabled>
inline void gxGpuSoftwareWriteColorSpan(GxGpuSoftwareState& software, i32 x, i32 y, i32 count, GxGpuSoftwareColorSpan span) {
	using namespace gx_gpu_span_detail;
#if defined(__ARM_NEON) || defined(__SSE2__)
	if (count >= SPAN_PIXELS) {
		const i32 vectorPixels = count & ~(SPAN_PIXELS - 1);
		if constexpr (BlendEnabled) {
			dispatchBlendMode(span.blendMode, [&]<u32 BlendMode>() {
				writeColorVectors<InterpolatesColor, DitherEnabled, true, BlendMode>(software, x, y, vectorPixels, span);
			});
		} else {
			writeColorVectors<InterpolatesColor, DitherEnabled, false, 0u>(software, x, y, vectorPixels, span);
		}
		x += vectorPixels;
		count -= vectorPixels;
	}
#endif
	writeColorScalar<InterpolatesColor, DitherEnabled, BlendEnabled>(software, x, y, count, span);
}

// sampler() returns the next pixel's fetched texture word, in pixel order.
template<bool RawTextureEnabled, bool SemiTransparencyEnabled, bool InterpolatesColor, bool DitherEnabled, typename Sampler>
inline void gxGpuSoftwareWriteTexturedSpan(GxGpuSoftwareState& software, i32 x, i32 y, i32 count, GxGpuSoftwareColorSpan span, Sampler& sampler) {
	using namespace gx_gpu_span_detail;
#if defined(__ARM_NEON) || defined(__SSE2__)
	if (count >= SPAN_PIXELS) {
		const i32 vectorPixels = count & ~(SPAN_PIXELS - 1);
		if constexpr (SemiTransparencyEnabled) {
			dispatchBlendMode(span.blendMode, [&]<u32 BlendMode>() {
				writeTexturedVectors<RawTextureEnabled, true, InterpolatesColor, DitherEnabled, BlendMode>(
					software, x, y, vectorPixels, span, sampler);
			});
		} else {
			writeTexturedVectors<RawTextureEnabled, false, InterpolatesColor, DitherEnabled, 0u>(
				software, x, y, vectorPixels, span, sampler);
		}
		x += vectorPixels;
		count -= vectorPixels;
	}
#endif
	writeTexturedScalar<RawTextureEnabled, SemiTransparencyEnabled, InterpolatesColor, DitherEnabled>(software, x, y, count, span, sampler);
}

} // namespace bmsx
