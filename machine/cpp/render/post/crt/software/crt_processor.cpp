/*
 * crt_processor.cpp - Software CRT post processor
 */

#include "render/post/crt/noise.h"

#include "common/clamp.h"
#include "render/backend/backend.h"
#include "render/presentation_chain.h"

#include <algorithm>
#include <array>
#include <cmath>

namespace bmsx {
namespace CRTPipeline::Software {
namespace {

inline f32 smoothstep(f32 edge0, f32 edge1, f32 x) {
	const f32 t = clamp((x - edge0) / (edge1 - edge0), 0.0f, 1.0f);
	return t * t * (3.0f - 2.0f * t);
}

inline u8 signalByte(f32 c) {
	return static_cast<u8>(clamp(c, 0.0f, 1.0f) * 255.0f + 0.5f);
}

constexpr auto kByteToLinearTable = [] {
	std::array<f32, 256> table{};
	for (u32 i = 0; i < table.size(); ++i) table[i] = static_cast<f32>(i) / 255.0f;
	return table;
}();

struct LinearRgb {
	f32 r;
	f32 g;
	f32 b;
};

inline LinearRgb unpackLinear(u32 pixel) {
	return {
		kByteToLinearTable[(pixel >> 16) & 0xFF],
		kByteToLinearTable[(pixel >> 8) & 0xFF],
		kByteToLinearTable[pixel & 0xFF],
	};
}

inline f32 luminance(const LinearRgb& c) {
	return c.r * 0.299f + c.g * 0.587f + c.b * 0.114f;
}

// The 2x target shares the source footprint and beam response across all
// four output pixels. Fixed-size host targets still sample at pixel centres.
template<i32 PixelSpan>
void renderBeam(SoftwareBackend& backend, const SoftwareTexture& frame, const CRTPipelineState& state) {
	u32* dst = backend.framebuffer();
	const i32 width = backend.width();
	const i32 height = backend.height();
	const i32 stride = backend.pitch() / sizeof(u32);
	const f32 stepX = static_cast<f32>(frame.width) / width;
	const f32 stepY = static_cast<f32>(frame.height) / height;
	const auto& options = state.options;
	const bool useTaps = options.applyBlur || options.applyFringing || options.applyScanlines || options.applyAperture;
	const auto noise = options.applyNoise ? noiseTextureBytes() : std::span<const u8>{};
	const u32 noiseX = state.noisePhase & (NOISE_WIDTH - 1u);
	const u32 noiseY = state.noisePhase / NOISE_WIDTH;

	for (i32 y = 0; y < height; y += PixelSpan) {
		const i32 sourceY = PixelSpan == 2 ? y / 2 : static_cast<i32>((y + 0.5f) * stepY);
		const u32* row = frame.data.data() + sourceY * frame.width;
		for (i32 x = 0; x < width; x += PixelSpan) {
			const i32 sourceX = PixelSpan == 2 ? x / 2 : static_cast<i32>((x + 0.5f) * stepX);
			const LinearRgb center = unpackLinear(row[sourceX]);
			LinearRgb color = center;
			if (options.applyColorBleed) {
				color.r += options.colorBleed[0];
				color.g += options.colorBleed[1];
				color.b += options.colorBleed[2];
			}

			f32 edge = 0.0f;
			if (useTaps) {
				const LinearRgb left = unpackLinear(row[std::max(sourceX - 1, 0)]);
				const LinearRgb right = unpackLinear(row[std::min(sourceX + 1, frame.width - 1)]);
				const LinearRgb blurred{
					(left.r + right.r) * 0.25f + center.r * 0.5f,
					(left.g + right.g) * 0.25f + center.g * 0.5f,
					(left.b + right.b) * 0.25f + center.b * 0.5f,
				};
				const f32 contrast = luminance({center.r - blurred.r, center.g - blurred.g, center.b - blurred.b});
				edge = smoothstep(0.01f, 0.05f, std::abs(contrast));
				if (options.applyBlur) {
					const f32 amount = options.blurIntensity * (1.0f - 0.75f * edge);
					color.r += (blurred.r - color.r) * amount;
					color.g += (blurred.g - color.g) * amount;
					color.b += (blurred.b - color.b) * amount;
				}
				if (options.applyFringing) {
					const f32 amount = 0.11f * edge;
					color.r += (right.r - color.r) * amount;
					color.g += (center.g - color.g) * amount;
					color.b += (left.b - color.b) * amount;
				}
			}

			const f32 lum = luminance(color);
			const f32 lit = smoothstep(0.015f, 0.060f, lum);
			const f32 beamWeight = (1.0f - edge) * lit;
			const f32 scanline = options.applyScanlines ? (0.036f + 0.028f * lum) * beamWeight : 0.0f;
			const f32 grain = options.noiseIntensity * (1.0f - 0.8f * lum) * lit;
			for (i32 dx = 0; dx < PixelSpan; ++dx) {
				LinearRgb channel = color;
				if (options.applyAperture) {
					const i32 triad = (x + dx) % 3;
					const f32 strength = 0.08f * beamWeight;
					channel.r *= 1.0f + (triad == 0 ? strength : -strength);
					channel.g *= 1.0f + (triad == 1 ? strength : -strength);
					channel.b *= 1.0f + (triad == 2 ? strength : -strength);
				}
				if (options.applyGlow) {
					const f32 glow = lum * lit;
					channel.r += options.glowColor[0] * glow;
					channel.g += options.glowColor[1] * glow;
					channel.b += options.glowColor[2] * glow;
				}
				for (i32 dy = 0; dy < PixelSpan; ++dy) {
					f32 gain = 1.0f + (((y + dy) & 1) ? -scanline : scanline);
					if (options.applyNoise) {
						const u32 nx = (noiseX + x + dx) & (NOISE_WIDTH - 1u);
						const u32 ny = (noiseY + y + dy) & (NOISE_HEIGHT - 1u);
						const u32 index = (ny * NOISE_WIDTH + nx) * 4u;
						const f32 pixel = kByteToLinearTable[noise[index]] - 0.5f;
						const f32 line = kByteToLinearTable[noise[index + 1u]] - 0.5f;
						gain += (pixel * 0.65f + line * 0.35f) * grain;
					}
					const f32 scale = lit * gain;
					const u32 red = signalByte(channel.r * scale);
					const u32 green = signalByte(channel.g * scale);
					const u32 blue = signalByte(channel.b * scale);
					dst[(y + dy) * stride + x + dx] = 0xFF000000u | (red << 16) | (green << 8) | blue;
				}
			}
		}
	}
}

} // namespace

} // namespace CRTPipeline::Software

void SoftwareBackend::renderCRT(const CRTPipelineState& state) {
	const auto& frame = *static_cast<const SoftwareTexture*>(state.colorTex);
	if (width() == frame.width * 2 && height() == frame.height * 2) {
		CRTPipeline::Software::renderBeam<2>(*this, frame, state);
	} else {
		CRTPipeline::Software::renderBeam<1>(*this, frame, state);
	}
}

} // namespace bmsx
