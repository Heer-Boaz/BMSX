#include "render/backend/software/gx_gpu_scanout.h"

#include "machine/devices/gx/gpu_pcrtc.h"
#include "spec/gx/vram.h"
#include "render/backend/software/gx_gpu_state.h"
#include "render/backend/pass/library.h"
#include "render/backend/software/gx_gpu_scanout_palette.h"

#include <algorithm>
#include <cstring>

#if defined(__ARM_NEON)
#include <arm_neon.h>
#elif defined(__SSE2__)
#include <emmintrin.h>
#endif

namespace bmsx {
namespace {

inline u32 rawWordAtAddress(
	const GxGpuSoftwareState& software,
	u32 address) {
	return software.vram[static_cast<size_t>(address) & software.vramWordMask];
}

// A software framebuffer stores ARGB, including PCRTC alpha. A display
// texture stores opaque colors, bottom row first, with one row per
// line of the field. Write the native texel order at composition time.
template<bool DisplayTexture>
struct ScanoutTarget {
#if BMSX_GLES2_MALI_SCANOUT
	static constexpr bool rgbaOrder = false; // Native ARGB8888 pixmaps
#else
	static constexpr bool rgbaOrder = DisplayTexture;
#endif
	u32* pixels;
	i32 stride;
	u32 rowShift;

	u32* row(u32 y) const {
		return pixels + static_cast<i32>(y >> rowShift) * stride;
	}

	static u32 pixel(u32 rgba) {
		if constexpr (DisplayTexture) rgba |= 0xff000000u;
		if constexpr (rgbaOrder) return rgba;
		return (rgba & 0xff00ff00u) | ((rgba & 0xffu) << 16u) | ((rgba >> 16u) & 0xffu);
	}

	template<u32 Operation>
	static void composite(u32* output, u32 word, u32 blendAlpha) {
		if constexpr (Operation == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA) {
			*output = (*output & 0x00ffffffu) | ((word & 0x8000u) << 16u);
		} else {
			const u32 source = GX_GPU_SOFTWARE_RGB555_RGBA[word];
			if constexpr (Operation == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA) {
				*output = pixel(source);
			} else if constexpr (Operation == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGB) {
				*output = (pixel(source) & 0x00ffffffu) | (*output & 0xff000000u);
			} else {
				const u32 destination = *output;
				constexpr bool sourceAlpha = Operation == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA
					|| Operation == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA;
				const u32 alpha = DisplayTexture ? 0xff000000u : (sourceAlpha ? source : destination) & 0xff000000u;
				if constexpr (Operation == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB
					|| Operation == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA) {
					// Doubling RGB555's one-bit alpha selects one of the two colors outright.
					const u32 mask = 0u - (word >> 15u);
					*output = alpha | (((pixel(source) & mask) | (destination & ~mask)) & 0x00ffffffu);
				} else {
					constexpr u32 r = rgbaOrder ? 0u : 16u;
					constexpr u32 b = rgbaOrder ? 16u : 0u;
					const u32 inverse = 255u - blendAlpha;
					const u32 red = ((source & 0xffu) * blendAlpha + ((destination >> r) & 0xffu) * inverse + 127u) / 255u;
					const u32 green = (((source >> 8u) & 0xffu) * blendAlpha + ((destination >> 8u) & 0xffu) * inverse + 127u) / 255u;
					const u32 blue = (((source >> 16u) & 0xffu) * blendAlpha + ((destination >> b) & 0xffu) * inverse + 127u) / 255u;
					*output = alpha | (red << r) | (green << 8u) | (blue << b);
				}
			}
		}
	}
};

template<bool DisplayTexture>
void fillBackgroundRows(
	const ScanoutTarget<DisplayTexture>& target,
	const GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout,
	i32 firstRow,
	i32 rowStep) {
	const u32 background = target.pixel(scanout.backgroundColor);
	for (i32 outputY = firstRow; outputY < state.height; outputY += rowStep) {
		std::fill_n(target.row(outputY), state.width, background);
	}
}

#if defined(__ARM_NEON) || defined(__SSE2__)
template<bool DisplayTexture>
void writeLinearRgbaRow(const GxGpuSoftwareState& software, u32* output, u32 address, u32 count) {
	constexpr bool rgbaOrder = ScanoutTarget<DisplayTexture>::rgbaOrder;
#if defined(__ARM_NEON)
	const uint16x8_t channelMask = vdupq_n_u16(31u);
	const uint16x8_t alphaMask = vdupq_n_u16(DisplayTexture ? 0xff00u : 0x8000u);
#endif
	// Each contiguous span ends at the installed-VRAM address wrap.
	while (count != 0u) {
		const size_t sourceIndex = static_cast<size_t>(address) & software.vramWordMask;
		const size_t spanCount = std::min(static_cast<size_t>(count), software.vram.size() - sourceIndex);
		const u16* source = software.vram.data() + sourceIndex;
		size_t index = 0u;
		for (; index + 8u <= spanCount; index += 8u) {
#if defined(__ARM_NEON)
			const uint16x8_t words = vld1q_u16(source + index);
			const uint16x8_t red5 = vandq_u16(words, channelMask);
			const uint16x8_t green5 = vandq_u16(vshrq_n_u16(words, 5), channelMask);
			const uint16x8_t blue5 = vandq_u16(vshrq_n_u16(words, 10), channelMask);
			const uint16x8_t red = vorrq_u16(vshlq_n_u16(red5, 3), vshrq_n_u16(red5, 2));
			const uint16x8_t green = vorrq_u16(vshlq_n_u16(green5, 3), vshrq_n_u16(green5, 2));
			const uint16x8_t blue = vorrq_u16(vshlq_n_u16(blue5, 3), vshrq_n_u16(blue5, 2));
			// Framebuffer alpha follows bit 15, display pixels are opaque.
			const uint16x8_t lowHalf = vorrq_u16(rgbaOrder ? red : blue, vshlq_n_u16(green, 8));
			const uint16x8_t highHalf = vorrq_u16(rgbaOrder ? blue : red, DisplayTexture ? alphaMask : vandq_u16(words, alphaMask));
			const uint32x4_t low = vorrq_u32(vmovl_u16(vget_low_u16(lowHalf)),
				vshlq_n_u32(vmovl_u16(vget_low_u16(highHalf)), 16));
			const uint32x4_t high = vorrq_u32(vmovl_u16(vget_high_u16(lowHalf)),
				vshlq_n_u32(vmovl_u16(vget_high_u16(highHalf)), 16));
			vst1q_u32(output + index, low);
			vst1q_u32(output + index + 4u, high);
#else
			const __m128i words = _mm_loadu_si128(reinterpret_cast<const __m128i*>(source + index));
			const __m128i mask = _mm_set1_epi16(31);
			const __m128i r = _mm_and_si128(words, mask);
			const __m128i g = _mm_and_si128(_mm_srli_epi16(words, 5), mask);
			const __m128i b = _mm_and_si128(_mm_srli_epi16(words, 10), mask);
			// Assemble two halfwords per output pixel, then interleave them.
			const __m128i low5 = _mm_or_si128(rgbaOrder ? r : b, _mm_slli_epi16(g, 8));
			const __m128i high5 = rgbaOrder ? b : r;
			const __m128i lowHalf = _mm_or_si128(_mm_slli_epi16(low5, 3),
				_mm_and_si128(_mm_srli_epi16(low5, 2), _mm_set1_epi16(0x0707)));
			const __m128i highHalf = _mm_or_si128(_mm_or_si128(_mm_slli_epi16(high5, 3), _mm_srli_epi16(high5, 2)),
				DisplayTexture ? _mm_set1_epi16(-256) : _mm_and_si128(words, _mm_set1_epi16(-32768)));
			_mm_storeu_si128(reinterpret_cast<__m128i*>(output + index), _mm_unpacklo_epi16(lowHalf, highHalf));
			_mm_storeu_si128(reinterpret_cast<__m128i*>(output + index + 4u), _mm_unpackhi_epi16(lowHalf, highHalf));
#endif
		}
		for (; index < spanCount; ++index) output[index] = ScanoutTarget<DisplayTexture>::pixel(GX_GPU_SOFTWARE_RGB555_RGBA[source[index]]);
		address += static_cast<u32>(spanCount);
		output += spanCount;
		count -= static_cast<u32>(spanCount);
	}
}
#endif

template<u32 Operation, bool DisplayTexture>
void writeCircuitRows(
	const GxGpuSoftwareState& software,
	const ScanoutTarget<DisplayTexture>& target,
	const GxGpuPcrtcScanout& scanout,
	const GxGpuPcrtcCircuit& circuit) {
	const u32 left = circuit.displayX;
	const u32 right = circuit.displayRight;
	u32 y = circuit.fieldDisplayY;
	if (scanout.compositionPath != GX_GPU_PCRTC_COMPOSE_GENERIC) {
		u32 address = circuit.linearFieldSourceY * GX_GPU_VRAM_X_ADDRESS_PERIOD + circuit.framebufferX;
		const u32 rowAdvance = circuit.linearFieldSourceRowStep * GX_GPU_VRAM_X_ADDRESS_PERIOD;
		for (u32 line = 0u; line < circuit.fieldDisplayLineCount; ++line) {
			u32* output = target.row(y) + left;
#if defined(__ARM_NEON) || defined(__SSE2__)
			if constexpr (Operation == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA) {
				writeLinearRgbaRow<DisplayTexture>(software, output, address, right - left);
			} else
#endif
			{
				for (u32 x = 0; x < right - left; ++x) {
					target.template composite<Operation>(output + x, rawWordAtAddress(software, address + x), scanout.blendAlpha);
				}
			}
			y += scanout.outputRowStep;
			address += rowAdvance;
		}
		return;
	}

	const u32 sourceXStart = circuit.framebufferX
		+ (circuit.sourcePhaseX * circuit.sourceDivisionMultiplierX >> GX_GPU_PCRTC_SOURCE_DIVISION_SHIFT);
	const u32 sourceRemainderStart = circuit.sourcePhaseX % circuit.magnificationX;
	u32 sourceYNumerator = circuit.fieldSourceNumeratorY;
	for (u32 line = 0u; line < circuit.fieldDisplayLineCount; ++line) {
		const u32 sourceY = circuit.framebufferY
			+ (sourceYNumerator * circuit.fieldSourceDivisionMultiplierY >> GX_GPU_PCRTC_SOURCE_DIVISION_SHIFT)
				* circuit.fieldSourceStride
			+ circuit.fieldSourcePhase;
		u32 address = sourceY * GX_GPU_VRAM_X_ADDRESS_PERIOD + sourceXStart;
		u32 sourceRemainder = sourceRemainderStart;
		u32* output = target.row(y);
		for (u32 x = left; x < right; ++x) {
			target.template composite<Operation>(output + x, rawWordAtAddress(software, address), scanout.blendAlpha);
			address += circuit.sourceAdvanceX;
			sourceRemainder += circuit.sourceRemainderStepX;
			if (sourceRemainder >= circuit.magnificationX) {
				sourceRemainder -= circuit.magnificationX;
				++address;
			}
		}
		y += scanout.outputRowStep;
		sourceYNumerator += circuit.fieldSourceNumeratorStepY;
	}
}

template<bool DisplayTexture>
void writeOutputRows(
	const GxGpuSoftwareState& software,
	const ScanoutTarget<DisplayTexture>& target,
	const GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout,
	i32 firstRow,
	i32 rowStep) {
	if (scanout.compositionPath == GX_GPU_PCRTC_COMPOSE_LINEAR_DIRECT_CIRCUIT1) {
		writeCircuitRows<GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA>(software, target, scanout, scanout.circuits[0]);
		return;
	}
	if (scanout.backgroundRequired != 0u) {
		fillBackgroundRows(target, state, scanout, firstRow, rowStep);
	}
	const auto writeCircuit = [&](const GxGpuPcrtcCircuit& circuit, u32 operation) {
		switch (operation) {
			case GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGB:
				if constexpr (!DisplayTexture) {
					writeCircuitRows<GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGB>(software, target, scanout, circuit);
					break;
				}
				[[fallthrough]];
			case GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA:
				writeCircuitRows<GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA>(software, target, scanout, circuit);
				break;
			case GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA:
				if constexpr (!DisplayTexture) writeCircuitRows<GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA>(software, target, scanout, circuit);
				break;
			case GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB:
				writeCircuitRows<GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB>(software, target, scanout, circuit);
				break;
			case GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA:
				writeCircuitRows<GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA>(software, target, scanout, circuit);
				break;
			case GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB:
				writeCircuitRows<GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB>(software, target, scanout, circuit);
				break;
			case GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA:
				writeCircuitRows<GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA>(software, target, scanout, circuit);
				break;
		}
	};
	writeCircuit(scanout.circuits[1], scanout.circuit2OutputPath);
	writeCircuit(scanout.circuits[0], scanout.circuit1OutputPath);
}

// A field has every second row of the picture. Each of its rows is shown twice:
// on its own row and on the one under it. The top row of field 1 has no row above it.
void showFieldRowsTwice(u32* pixels, i32 pixelsPerRow, const GxGpuPipelineState& state, i32 field) {
	const size_t rowBytes = static_cast<size_t>(state.width) * sizeof(u32);
	if (field == 1) std::memcpy(pixels, pixels + pixelsPerRow, rowBytes);
	for (i32 outputY = field; outputY < state.height - 1; outputY += 2) {
		u32* row = pixels + static_cast<size_t>(outputY) * static_cast<size_t>(pixelsPerRow);
		std::memcpy(row + pixelsPerRow, row, rowBytes);
	}
}

} // namespace

void scanoutGxGpuSoftwareVram(
	const GxGpuSoftwareState& software,
	u32* pixels,
	i32 pixelsPerRow,
	const GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout
) {
	const ScanoutTarget<false> target{pixels, pixelsPerRow, 0u};
	if (scanout.interlaced) {
		const i32 field = static_cast<i32>(scanout.field);
		writeOutputRows(software, target, state, scanout, field, 2);
		showFieldRowsTwice(pixels, pixelsPerRow, state, field);
		return;
	}
	writeOutputRows(software, target, state, scanout, 0, 1);
}

#if BMSX_GLES2_SOFTWARE_GX
void scanoutGxGpuDisplayTexture(
	const GxGpuSoftwareState& software,
	u32* pixels,
	i32 stride,
	i32 rows,
	const GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout
) {
	const ScanoutTarget<true> target{
		pixels + (rows - 1) * stride, -stride, static_cast<u32>(scanout.interlaced)};
	const i32 field = scanout.interlaced ? static_cast<i32>(scanout.field) : 0;
	writeOutputRows(software, target, state, scanout, field, scanout.interlaced ? 2 : 1);
}
#endif

} // namespace bmsx
