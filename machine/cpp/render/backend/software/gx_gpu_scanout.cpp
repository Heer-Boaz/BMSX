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

enum class GenericCircuitOperation : u32 {
	WriteRgba,
	WriteRgb,
	WriteAlpha,
	BlendSourceRgb,
	BlendSourceRgba,
	BlendConstantRgb,
	BlendConstantRgba,
};

enum class LinearCircuitOperation : u32 {
	WriteRgb,
	WriteRgba,
	WriteAlpha,
	BlendSourceRgb,
	BlendSourceRgba,
	BlendConstantRgb,
	BlendConstantRgba,
};

inline u32 rawWordAtAddress(
	const GxGpuSoftwareState& software,
	u32 address) {
	return software.vram[static_cast<size_t>(address) & software.vramWordMask];
}

inline u32 circuitPixel(
	const GxGpuSoftwareState& software,
	u32 sourceX,
	u32 sourceY) {
	return GX_GPU_SOFTWARE_RGB555_RGBA[rawWordAtAddress(software, sourceY * GX_GPU_VRAM_X_ADDRESS_PERIOD + sourceX)];
}

// A software framebuffer stores ARGB, including PCRTC alpha. A display
// texture stores opaque RGBA8 bytes, bottom row first, with one row per
// line of the current field. Neither needs a post-scanout conversion.
template<bool DisplayTexture>
struct ScanoutTarget {
	u32* pixels;
	i32 stride;
	u32 rowShift;

	u32* row(u32 y) const {
		return pixels + static_cast<i32>(y >> rowShift) * stride;
	}

	static u32 pixel(u32 rgba) {
		if constexpr (DisplayTexture) return rgba | 0xff000000u;
		return (rgba & 0xff00ff00u) | ((rgba & 0xffu) << 16u) | ((rgba >> 16u) & 0xffu);
	}

	static u32 blend(u32 destination, u32 source, u32 blendAlpha, u32 outputAlpha) {
		const u32 foreground = pixel(source);
		const u32 inverseAlpha = 255u - blendAlpha;
		const u32 low = ((foreground & 0xffu) * blendAlpha + (destination & 0xffu) * inverseAlpha + 127u) / 255u;
		const u32 green = (((foreground >> 8u) & 0xffu) * blendAlpha + ((destination >> 8u) & 0xffu) * inverseAlpha + 127u) / 255u;
		const u32 high = (((foreground >> 16u) & 0xffu) * blendAlpha + ((destination >> 16u) & 0xffu) * inverseAlpha + 127u) / 255u;
		return (DisplayTexture ? 0xff000000u : outputAlpha) | (high << 16u) | (green << 8u) | low;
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
			const uint16x8_t lowHalf = vorrq_u16(DisplayTexture ? red : blue, vshlq_n_u16(green, 8));
			const uint16x8_t highHalf = vorrq_u16(DisplayTexture ? blue : red, DisplayTexture ? alphaMask : vandq_u16(words, alphaMask));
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
			const __m128i low5 = _mm_or_si128(DisplayTexture ? r : b, _mm_slli_epi16(g, 8));
			const __m128i high5 = DisplayTexture ? b : r;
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

template<LinearCircuitOperation Operation, bool DisplayTexture>
void writeLinearCircuitRows(
	const GxGpuSoftwareState& software,
	const ScanoutTarget<DisplayTexture>& target,
	const GxGpuPcrtcScanout& scanout,
	const GxGpuPcrtcCircuit& circuit) {
	const u32 left = circuit.displayX;
	const u32 right = circuit.displayRight;
	u32 sourceY = circuit.linearFieldSourceY;
	u32 y = circuit.fieldDisplayY;
	for (u32 line = 0u; line < circuit.fieldDisplayLineCount; line += 1u) {
		u32 address = sourceY * GX_GPU_VRAM_X_ADDRESS_PERIOD
			+ circuit.framebufferX + left - circuit.displayX;
		u32* output = target.row(y) + left;
#if defined(__ARM_NEON) || defined(__SSE2__)
		if constexpr (Operation == LinearCircuitOperation::WriteRgba) {
			writeLinearRgbaRow<DisplayTexture>(software, output, address, right - left);
		} else
#endif
		{
			for (u32 outputX = left; outputX < right; outputX += 1u) {
				const u32 word = rawWordAtAddress(software, address);
				if constexpr (Operation == LinearCircuitOperation::WriteAlpha) {
					*output = (*output & 0x00ffffffu) | ((word & 0x8000u) << 16u);
				} else if constexpr (Operation == LinearCircuitOperation::BlendConstantRgb
					|| Operation == LinearCircuitOperation::BlendConstantRgba) {
					if constexpr (Operation == LinearCircuitOperation::BlendConstantRgba) {
						*output = target.blend(
							*output, GX_GPU_SOFTWARE_RGB555_RGBA[word], scanout.blendAlpha, (word & 0x8000u) << 16u);
					} else {
						*output = target.blend(
							*output, GX_GPU_SOFTWARE_RGB555_RGBA[word], scanout.blendAlpha, *output & 0xff000000u);
					}
				} else {
					const u32 sourceRgba = target.pixel(GX_GPU_SOFTWARE_RGB555_RGBA[word]);
					if constexpr (Operation == LinearCircuitOperation::WriteRgb) {
						*output = (sourceRgba & 0x00ffffffu) | (*output & 0xff000000u);
					} else if constexpr (Operation == LinearCircuitOperation::WriteRgba) {
						*output = sourceRgba;
					} else if constexpr (Operation == LinearCircuitOperation::BlendSourceRgb
						|| Operation == LinearCircuitOperation::BlendSourceRgba) {
						const u32 sourceMask = 0u - (word >> 15u);
						const u32 destination = *output;
						const u32 rgb = (sourceRgba & sourceMask & 0x00ffffffu)
							| (destination & ~sourceMask & 0x00ffffffu);
						if constexpr (!DisplayTexture && Operation == LinearCircuitOperation::BlendSourceRgba) {
							*output = rgb | ((word & 0x8000u) << 16u);
						} else {
							*output = rgb | (destination & 0xff000000u);
						}
					}
				}
				address += 1u;
				output += 1;
			}
		}
		y += scanout.outputRowStep;
		sourceY += circuit.linearFieldSourceRowStep;
	}
}

template<bool DisplayTexture>
void writeLinearOutputRows(
	const GxGpuSoftwareState& software,
	const ScanoutTarget<DisplayTexture>& target,
	const GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout,
	i32 firstRow,
	i32 rowStep) {
	const GxGpuPcrtcCircuit& circuit1 = scanout.circuits[0u];
	const GxGpuPcrtcCircuit& circuit2 = scanout.circuits[1u];
	if (scanout.backgroundRequired != 0u) {
		fillBackgroundRows(target, state, scanout, firstRow, rowStep);
	}
	if (scanout.circuit2OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGB) {
		writeLinearCircuitRows<LinearCircuitOperation::WriteRgb>(software, target, scanout, circuit2);
	} else if (scanout.circuit2OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA) {
		writeLinearCircuitRows<LinearCircuitOperation::WriteRgba>(software, target, scanout, circuit2);
	} else if (!DisplayTexture && scanout.circuit2OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA) {
		writeLinearCircuitRows<LinearCircuitOperation::WriteAlpha>(software, target, scanout, circuit2);
	}
	if (scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGB) {
		writeLinearCircuitRows<LinearCircuitOperation::WriteRgb>(software, target, scanout, circuit1);
	} else if (scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA) {
		writeLinearCircuitRows<LinearCircuitOperation::WriteRgba>(software, target, scanout, circuit1);
	} else if (!DisplayTexture && scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA) {
		writeLinearCircuitRows<LinearCircuitOperation::WriteAlpha>(software, target, scanout, circuit1);
	} else if (scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB) {
		writeLinearCircuitRows<LinearCircuitOperation::BlendSourceRgb>(software, target, scanout, circuit1);
	} else if (scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA) {
		writeLinearCircuitRows<LinearCircuitOperation::BlendSourceRgba>(software, target, scanout, circuit1);
	} else if (scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB) {
		writeLinearCircuitRows<LinearCircuitOperation::BlendConstantRgb>(software, target, scanout, circuit1);
	} else if (scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA) {
		writeLinearCircuitRows<LinearCircuitOperation::BlendConstantRgba>(software, target, scanout, circuit1);
	}
}

template<GenericCircuitOperation Operation, bool DisplayTexture>
void writeGenericCircuitRows(
	const GxGpuSoftwareState& software,
	const ScanoutTarget<DisplayTexture>& target,
	const GxGpuPcrtcScanout& scanout,
	const GxGpuPcrtcCircuit& circuit) {
	const u32 left = circuit.displayX;
	const u32 right = circuit.displayRight;
	const u32 sourceXStart = circuit.framebufferX
		+ (circuit.sourcePhaseX * circuit.sourceDivisionMultiplierX >> GX_GPU_PCRTC_SOURCE_DIVISION_SHIFT);
	const u32 sourceRemainderStart = circuit.sourcePhaseX % circuit.magnificationX;
	u32 sourceYNumerator = circuit.fieldSourceNumeratorY;
	u32 y = circuit.fieldDisplayY;
	for (u32 line = 0u; line < circuit.fieldDisplayLineCount; line += 1u) {
		const u32 sourceY = circuit.framebufferY
			+ (sourceYNumerator * circuit.fieldSourceDivisionMultiplierY >> GX_GPU_PCRTC_SOURCE_DIVISION_SHIFT)
				* circuit.fieldSourceStride
			+ circuit.fieldSourcePhase;
		u32 sourceX = sourceXStart;
		u32 sourceRemainder = sourceRemainderStart;
		u32* output = target.row(y) + left;
		for (u32 outputX = left; outputX < right; outputX += 1u) {
			const u32 source = circuitPixel(software, sourceX, sourceY);
			if constexpr (Operation == GenericCircuitOperation::WriteRgba) {
				*output = target.pixel(source);
			} else if constexpr (Operation == GenericCircuitOperation::WriteRgb) {
				*output = (target.pixel(source) & 0x00ffffffu) | (*output & 0xff000000u);
			} else if constexpr (Operation == GenericCircuitOperation::WriteAlpha) {
				*output = (*output & 0x00ffffffu) | (source & 0xff000000u);
			} else if constexpr (Operation == GenericCircuitOperation::BlendSourceRgb
				|| Operation == GenericCircuitOperation::BlendSourceRgba) {
				const u32 doubledAlpha = (source >> 23u) & 0x1feu;
				const u32 blendAlpha = (doubledAlpha | (0u - (doubledAlpha >> 8u))) & 0xffu;
				if constexpr (Operation == GenericCircuitOperation::BlendSourceRgba) {
					*output = target.blend(*output, source, blendAlpha, source & 0xff000000u);
				} else {
					*output = target.blend(*output, source, blendAlpha, *output & 0xff000000u);
				}
			} else {
				if constexpr (Operation == GenericCircuitOperation::BlendConstantRgba) {
					*output = target.blend(*output, source, scanout.blendAlpha, source & 0xff000000u);
				} else {
					*output = target.blend(*output, source, scanout.blendAlpha, *output & 0xff000000u);
				}
			}
			sourceX += circuit.sourceAdvanceX;
			sourceRemainder += circuit.sourceRemainderStepX;
			if (sourceRemainder >= circuit.magnificationX) {
				sourceRemainder -= circuit.magnificationX;
				sourceX += 1u;
			}
			output += 1;
		}
		y += scanout.outputRowStep;
		sourceYNumerator += circuit.fieldSourceNumeratorStepY;
	}
}

template<bool DisplayTexture>
void writeGenericOutputRows(
	const GxGpuSoftwareState& software,
	const ScanoutTarget<DisplayTexture>& target,
	const GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout,
	i32 firstRow,
	i32 rowStep) {
	if (scanout.backgroundRequired != 0u) {
		fillBackgroundRows(target, state, scanout, firstRow, rowStep);
	}
	const GxGpuPcrtcCircuit& circuit2 = scanout.circuits[1u];
	if (scanout.circuit2OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGB) {
		writeGenericCircuitRows<GenericCircuitOperation::WriteRgb>(software, target, scanout, circuit2);
	} else if (scanout.circuit2OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA) {
		writeGenericCircuitRows<GenericCircuitOperation::WriteRgba>(software, target, scanout, circuit2);
	} else if (!DisplayTexture && scanout.circuit2OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA) {
		writeGenericCircuitRows<GenericCircuitOperation::WriteAlpha>(software, target, scanout, circuit2);
	}
	const GxGpuPcrtcCircuit& circuit1 = scanout.circuits[0u];
	if (scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGB) {
		writeGenericCircuitRows<GenericCircuitOperation::WriteRgb>(software, target, scanout, circuit1);
	} else if (scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA) {
		writeGenericCircuitRows<GenericCircuitOperation::WriteRgba>(software, target, scanout, circuit1);
	} else if (!DisplayTexture && scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA) {
		writeGenericCircuitRows<GenericCircuitOperation::WriteAlpha>(software, target, scanout, circuit1);
	} else if (scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB) {
		writeGenericCircuitRows<GenericCircuitOperation::BlendSourceRgb>(software, target, scanout, circuit1);
	} else if (scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA) {
		writeGenericCircuitRows<GenericCircuitOperation::BlendSourceRgba>(software, target, scanout, circuit1);
	} else if (scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB) {
		writeGenericCircuitRows<GenericCircuitOperation::BlendConstantRgb>(software, target, scanout, circuit1);
	} else if (scanout.circuit1OutputPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA) {
		writeGenericCircuitRows<GenericCircuitOperation::BlendConstantRgba>(software, target, scanout, circuit1);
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
		writeLinearCircuitRows<LinearCircuitOperation::WriteRgba>(
			software,
			target,
			scanout,
			scanout.circuits[0u]);
		return;
	}
	if (scanout.compositionPath == GX_GPU_PCRTC_COMPOSE_LINEAR) {
		writeLinearOutputRows(software, target, state, scanout, firstRow, rowStep);
		return;
	}
	writeGenericOutputRows(software, target, state, scanout, firstRow, rowStep);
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
	i32 rows,
	const GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout
) {
	const ScanoutTarget<true> target{
		pixels + (rows - 1) * state.width, -state.width, static_cast<u32>(scanout.interlaced)};
	const i32 field = scanout.interlaced ? static_cast<i32>(scanout.field) : 0;
	writeOutputRows(software, target, state, scanout, field, scanout.interlaced ? 2 : 1);
}
#endif

} // namespace bmsx
