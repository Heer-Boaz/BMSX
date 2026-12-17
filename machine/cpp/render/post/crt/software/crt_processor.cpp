/*
 * crt_processor.cpp - Software CRT post processor
 */

#include "crt_processor.h"
#include "render/post/crt/noise.h"

#include "common/clamp.h"
#include "render/backend/backend.h"
#include "render/backend/pass/library.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>

namespace bmsx {
namespace CRTPipeline {
namespace Software {

namespace {

constexpr f32 kLumaR = 0.299f;
constexpr f32 kLumaG = 0.587f;
constexpr f32 kLumaB = 0.114f;

constexpr f32 kScanlineDepth = 0.07f;
constexpr f32 kApertureStrength = 0.08f;
constexpr f32 kFringingBasePx = 0.8f;
constexpr f32 kFringingQuadCoef = 2.5f;
constexpr f32 kFringingContrastCoef = 0.4f;
constexpr f32 kFringingMix = 0.11f;
constexpr f32 kFringingOffset = 0.5f;

constexpr f32 kBlackCutoff = 0.015f;
constexpr f32 kBlackSoft = 0.060f;

inline f32 smoothstep(f32 edge0, f32 edge1, f32 x) {
	const f32 t = clamp((x - edge0) / (edge1 - edge0), 0.0f, 1.0f);
	return t * t * (3.0f - 2.0f * t);
}

inline u8 signalByte(f32 c) {
	return static_cast<u8>(clamp(c, 0.0f, 1.0f) * 255.0f + 0.5f);
}

std::array<f32, 256> buildByteToLinearTable() {
	std::array<f32, 256> table{};
	for (i32 i = 0; i < 256; ++i) {
		table[static_cast<size_t>(i)] = static_cast<f32>(i) / 255.0f;
	}
	return table;
}

const std::array<f32, 256> kByteToLinearTable = buildByteToLinearTable();

struct LinearRgb {
	f32 r = 0.0f;
	f32 g = 0.0f;
	f32 b = 0.0f;
};

inline LinearRgb unpackLinear(u32 pixel, const std::array<f32, 256>& table) {
	const u8 r = (pixel >> 16) & 0xFF;
	const u8 g = (pixel >> 8) & 0xFF;
	const u8 b = pixel & 0xFF;
	return {table[r], table[g], table[b]};
}

inline LinearRgb sampleTexel(const u32* src, i32 width, i32 height, i32 x, i32 y,
							const std::array<f32, 256>& table) {
	return unpackLinear(src[clamp(y, 0, height - 1) * width + clamp(x, 0, width - 1)], table);
}

inline f32 luminance(const LinearRgb& c) {
	return c.r * kLumaR + c.g * kLumaG + c.b * kLumaB;
}

struct BlurContrast {
	LinearRgb center;
	LinearRgb blurred;
	f32 contrast = 0.0f;
};

// Per axis, the contrast kernel weighs the centre and the source pixel on the
// output pixel's side 2:1. The GPU passes read that weighted neighbourhood with
// one LINEAR tap a third of a texel towards that side and use it as the blur as
// well; at the edge the clamped tap reads the pixel itself.
inline BlurContrast applyBlurAndContrast(const u32* row, const u32* nearRow, i32 x, i32 nearX,
	const std::array<f32, 256>& table) {
	const auto center = unpackLinear(row[x], table);
	const auto horizontal = unpackLinear(row[nearX], table);
	const auto vertical = unpackLinear(nearRow[x], table);
	const auto diagonal = unpackLinear(nearRow[nearX], table);
	const LinearRgb near{
		((diagonal.r + vertical.r * 2.0f) + (horizontal.r + center.r * 2.0f) * 2.0f) * (1.0f / 9.0f),
		((diagonal.g + vertical.g * 2.0f) + (horizontal.g + center.g * 2.0f) * 2.0f) * (1.0f / 9.0f),
		((diagonal.b + vertical.b * 2.0f) + (horizontal.b + center.b * 2.0f) * 2.0f) * (1.0f / 9.0f),
	};
	const LinearRgb neighborhood{near.r * 9.0f - center.r, near.g * 9.0f - center.g, near.b * 9.0f - center.b};
	return {center, near, std::abs(luminance(center) - luminance(neighborhood) * 0.125f)};
}

} // namespace

void renderCRT(SoftwareBackend& backend, const CRTPipelineState& state) {
	auto* colorTex = static_cast<SoftwareTexture*>(state.colorTex);
	const u32* src = colorTex->data.data();
	const i32 srcWidth = colorTex->width;
	const i32 srcHeight = colorTex->height;
	u32* dst = backend.framebuffer();
	const i32 dstWidth = backend.width();
	const i32 dstHeight = backend.height();
	const i32 dstPitch = backend.pitch();

	const i32 dstPixelsPerRow = dstPitch / sizeof(u32);

	const auto& table = kByteToLinearTable;
	const f32 invOutW = 1.0f / static_cast<f32>(dstWidth);
	const f32 invOutH = 1.0f / static_cast<f32>(dstHeight);
	const f32 srcWf = static_cast<f32>(srcWidth);
	const f32 srcHf = static_cast<f32>(srcHeight);
	const f32 targetScale = static_cast<f32>(state.scale);
	// At scale 2 the near neighbour lies on the output pixel's side of its
	// source pixel; at scale 1 it is the next one.
	const bool nearIsNext = state.scale == 1;
	const auto& options = state.options;
	const bool usesCollapsedKernel = options.applyBlur || options.applyFringing || options.applyAperture || options.applyScanlines;
	const auto noise = options.applyNoise ? noiseTextureBytes() : std::span<const u8>{};
	const u32 noiseX = state.noisePhase & (NOISE_WIDTH - 1u);
	const u32 noiseY = state.noisePhase / NOISE_WIDTH;
	const u32* sampleSource = src;

	for (i32 y = 0; y < dstHeight; ++y) {
		const f32 uvY = (static_cast<f32>(y) + 0.5f) * invOutH;
		u32* dstRow = dst + y * dstPixelsPerRow;
		// Nearest filtering reads the source pixel under the output pixel's centre.
		const f32 sourceY = uvY * srcHf;
		const i32 sourceRow = static_cast<i32>(sourceY);
		// Beam and gap alternate per target line: at scale 2 the upper half of
		// a source line is beam and blurs towards the line above, the lower half
		// is gap and blurs towards the line below.
		const i32 targetRow = static_cast<i32>(sourceY * targetScale);
		const bool nearBelow = nearIsNext || (targetRow & 1) != 0;
		const u32* row = sampleSource + sourceRow * srcWidth;
		const u32* nearRow = sampleSource + (nearBelow ? std::min(sourceRow + 1, srcHeight - 1) : std::max(sourceRow - 1, 0)) * srcWidth;
		const f32 scanlinePhase = (targetRow & 1) != 0 ? -1.0f : 1.0f;
		// One grain per target pixel.
		const u32 noiseRow = ((static_cast<u32>(targetRow) + noiseY) & (NOISE_HEIGHT - 1u)) * NOISE_WIDTH * 4u;
		const f32 lineNoise = options.applyNoise ? static_cast<f32>(noise[noiseRow + 1u]) / 255.0f - 0.5f : 0.0f;
		for (i32 x = 0; x < dstWidth; ++x) {
			const f32 uvX = (static_cast<f32>(x) + 0.5f) * invOutW;
			const f32 sourceX = uvX * srcWf;
			const i32 sourceColumn = static_cast<i32>(sourceX);
			const i32 targetColumn = static_cast<i32>(sourceX * targetScale);
			const i32 nearColumn = nearIsNext || (targetColumn & 1) != 0 ? std::min(sourceColumn + 1, srcWidth - 1) : std::max(sourceColumn - 1, 0);

			BlurContrast bc;
			if (usesCollapsedKernel) {
				bc = applyBlurAndContrast(row, nearRow, sourceColumn, nearColumn, table);
			} else {
				bc.center = unpackLinear(row[sourceColumn], table);
				bc.blurred = bc.center;
				bc.contrast = 0.0f;
			}
			const LinearRgb baseTex = bc.center;
			LinearRgb color = bc.center;

			if (options.applyColorBleed) {
				color.r += options.colorBleed[0];
				color.g += options.colorBleed[1];
				color.b += options.colorBleed[2];
			}

			const f32 edge = smoothstep(0.01f, 0.05f, bc.contrast);

			if (options.applyBlur) {
				const f32 blurEdge = 1.0f - (0.75f * edge);
				const f32 blurK = blurEdge * options.blurIntensity;
				color.r += (bc.blurred.r - color.r) * blurK;
				color.g += (bc.blurred.g - color.g) * blurK;
				color.b += (bc.blurred.b - color.b) * blurK;
			}

			if (options.applyFringing) {
				const f32 mixK = kFringingMix * edge;
				const f32 dUVx = uvX - kFringingOffset;
				const f32 dUVy = uvY - kFringingOffset;
				const f32 d = std::sqrt(dUVx * dUVx + dUVy * dUVy) * 1.41421356f;
				const f32 invD = (d > 0.0f) ? (1.0f / d) : 0.0f;
				const f32 dirX = (d > 0.0f) ? (dUVx * invD) : 1.0f;
				const f32 dirY = (d > 0.0f) ? (dUVy * invD) : 0.0f;
				const f32 shiftPx = kFringingBasePx +
									kFringingQuadCoef * (d * d) +
									kFringingContrastCoef * bc.contrast;
				const f32 shiftX = dirX * shiftPx;
				const f32 shiftY = dirY * shiftPx;

				// A nearest tap a shift away from the texel centre reads the
				// texel floor(0.5 + shift) further on.
				const LinearRgb rSample = sampleTexel(sampleSource, srcWidth, srcHeight,
					sourceColumn + static_cast<i32>(std::floor(0.5f + shiftX)),
					sourceRow + static_cast<i32>(std::floor(0.5f + shiftY)), table);
				const LinearRgb bSample = sampleTexel(sampleSource, srcWidth, srcHeight,
					sourceColumn + static_cast<i32>(std::floor(0.5f - shiftX)),
					sourceRow + static_cast<i32>(std::floor(0.5f - shiftY)), table);
				const LinearRgb fringed{rSample.r, baseTex.g, bSample.b};
				color.r += (fringed.r - color.r) * mixK;
				color.g += (fringed.g - color.g) * mixK;
				color.b += (fringed.b - color.b) * mixK;
			}

			if (options.applyScanlines) {
				const f32 lum = luminance(color);
				const f32 A = kScanlineDepth + (0.12f - kScanlineDepth) * lum;
				f32 mask = 1.0f - A * (0.5f - 0.5f * scanlinePhase);
				mask /= (1.0f - 0.5f * A);
				const f32 k = smoothstep(kBlackCutoff, kBlackSoft, lum);
				const f32 scale = 1.0f + k * (mask - 1.0f);
				const f32 scanR = color.r * scale;
				const f32 scanG = color.g * scale;
				const f32 scanB = color.b * scale;
				color.r = scanR * (1.0f - edge) + color.r * edge;
				color.g = scanG * (1.0f - edge) + color.g * edge;
				color.b = scanB * (1.0f - edge) + color.b * edge;
			}

			if (options.applyAperture) {
				// A triad spans three target pixels.
				const i32 aperturePhase = targetColumn % 3;
				const f32 r = aperturePhase == 0 ? 1.0f : 0.0f;
				const f32 g = aperturePhase == 1 ? 1.0f : 0.0f;
				const f32 b = aperturePhase == 2 ? 1.0f : 0.0f;
				const f32 maskR = 1.0f + kApertureStrength * ((r * 2.0f) - 1.0f);
				const f32 maskG = 1.0f + kApertureStrength * ((g * 2.0f) - 1.0f);
				const f32 maskB = 1.0f + kApertureStrength * ((b * 2.0f) - 1.0f);
				const f32 lum = luminance(color);
				f32 k = smoothstep(0.0f, 0.25f, lum);
				k = std::sqrt(k);
				const f32 apertureR = color.r * (1.0f + k * (maskR - 1.0f));
				const f32 apertureG = color.g * (1.0f + k * (maskG - 1.0f));
				const f32 apertureB = color.b * (1.0f + k * (maskB - 1.0f));
				color.r = apertureR * (1.0f - edge) + color.r * edge;
				color.g = apertureG * (1.0f - edge) + color.g * edge;
				color.b = apertureB * (1.0f - edge) + color.b * edge;
			}

			if (options.applyGlow) {
				const f32 lum = luminance(color);
				const f32 k = smoothstep(kBlackCutoff, kBlackSoft, lum);
				const f32 glow = lum * k;
				color.r += options.glowColor[0] * glow;
				color.g += options.glowColor[1] * glow;
				color.b += options.glowColor[2] * glow;
			}

			if (options.applyNoise) {
				const u32 pixelX = (static_cast<u32>(targetColumn) + noiseX) & (NOISE_WIDTH - 1u);
				const f32 pixNoise = static_cast<f32>(noise[noiseRow + pixelX * 4u]) / 255.0f - 0.5f;
				const f32 lum = luminance(color);
				const f32 n = pixNoise * 0.65f + lineNoise * 0.35f;
				const f32 k = smoothstep(kBlackCutoff, kBlackSoft, lum);
				const f32 amp = options.noiseIntensity * (1.0f - 0.8f * lum);
				color.r += color.r * (n * amp * k);
				color.g += color.g * (n * amp * k);
				color.b += color.b * (n * amp * k);
			}

			const f32 lumFinal = luminance(color);
			const f32 keep = smoothstep(kBlackCutoff, kBlackSoft, lumFinal);
			color.r *= keep;
			color.g *= keep;
			color.b *= keep;

			const u8 r = signalByte(color.r);
			const u8 g = signalByte(color.g);
			const u8 b = signalByte(color.b);
			dstRow[x] = (0xFF << 24) | (r << 16) | (g << 8) | b;
		}
	}
}

} // namespace Software
} // namespace CRTPipeline
} // namespace bmsx
