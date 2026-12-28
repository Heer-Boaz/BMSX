/*
 * crt_processor.cpp - Software CRT post processor
 */

#include "render/post/crt/noise.h"
#include "render/post/crt/signal.h"

#include "render/backend/backend.h"
#include "render/presentation_chain.h"

#include <algorithm>
#include <cstring>
#include <type_traits>

namespace bmsx {
namespace CRTPipeline::Software {
namespace {

template<typename F>
struct LinearRgb {
	F r;
	F g;
	F b;
};

// Channel lanes follow adjacent source pixels. The two columns of a
// doubled picture interleave only at the store, not during filtering.
inline f32 linear(u32 byte) { return static_cast<f32>(byte) * (1.0f / 255.0f); }
using CRTPipeline::signalByte;

#if defined(__GNUC__) && (defined(__SSE2__) || defined(__ARM_NEON))
using PixelBlock = u32 __attribute__((vector_size(16)));
using LinearBlock = f32 __attribute__((vector_size(16)));
using IntBlock = i32 __attribute__((vector_size(16)));
using GrainBlock = u8 __attribute__((vector_size(4)));
using GrainPairs = u16 __attribute__((vector_size(8)));

inline LinearBlock linear(PixelBlock bytes) {
	return __builtin_convertvector(__builtin_convertvector(bytes, IntBlock), LinearBlock) * (1.0f / 255.0f);
}

inline PixelBlock signalByte(LinearBlock signal) {
	const auto values = __builtin_convertvector(signal * 255.0f + 0.5f, IntBlock);
	return __builtin_convertvector(values < 0 ? 0 : (values > 255 ? 255 : values), PixelBlock);
}
#else
using PixelBlock = u32;
#endif

template<typename Word, i32 PixelSpan>
inline Word loadGrain(const u8* line, u32 x) {
	if constexpr (sizeof(Word) == sizeof(u32)) {
		if constexpr (PixelSpan == 1) return line[x];
		return line[x] | (line[(x + 1) & (NOISE_WIDTH - 1u)] << 8);
	}
#if defined(__GNUC__) && (defined(__SSE2__) || defined(__ARM_NEON))
	else {
		// Load four or eight adjacent texels. Only the block crossing
		// the texture seam wraps back to the start of this scanline.
		std::conditional_t<PixelSpan == 1, GrainBlock, GrainPairs> samples;
		if (x + sizeof(samples) <= NOISE_WIDTH) {
			std::memcpy(&samples, line + x, sizeof(samples));
		} else {
			u8* bytes = reinterpret_cast<u8*>(&samples);
			for (u32 i = 0; i < sizeof(samples); ++i) bytes[i] = line[(x + i) & (NOISE_WIDTH - 1u)];
		}
		return __builtin_convertvector(samples, PixelBlock);
	}
#endif
}

template<typename Word>
inline auto unpackLinear(const u32* pixels) {
	Word word;
	std::memcpy(&word, pixels, sizeof(word));
	return LinearRgb{
		linear((word >> 16) & 255),
		linear((word >> 8) & 255),
		linear(word & 255),
	};
}

template<typename F>
inline F luminance(LinearRgb<F> c) {
	return c.r * 0.299f + c.g * 0.587f + c.b * 0.114f;
}

template<typename F>
struct Signal {
	LinearRgb<F> color;
	F edge;
};

template<i32 PixelSpan>
struct BeamRow {
	const CRTPipelineOptions& options;
	const u32* source;
	i32 width;
	u32* target;
	i32 stride;
	i32 y;
	u32 noiseX;
	const u8* noise[PixelSpan];

	template<typename Word>
	auto readSignal(i32 sourceX) const {
		const auto center = unpackLinear<Word>(source + sourceX);
		using F = decltype(center.r);
		auto color = center;
		if (options.applyColorBleed) {
			color.r += options.colorBleed[0];
			color.g += options.colorBleed[1];
			color.b += options.colorBleed[2];
		}

		F edge{};
		if (options.needsNeighbours()) {
			const auto left = unpackLinear<Word>(source + std::max(sourceX - 1, 0));
			const auto right = unpackLinear<Word>(source + std::min(sourceX + 1, width - 1));
			const LinearRgb blurred{
				(left.r + right.r) * 0.25f + center.r * 0.5f,
				(left.g + right.g) * 0.25f + center.g * 0.5f,
				(left.b + right.b) * 0.25f + center.b * 0.5f,
			};
			const F contrast = luminance(LinearRgb{center.r - blurred.r, center.g - blurred.g, center.b - blurred.b});
			edge = beamEdge(contrast < 0.0f ? -contrast : contrast);
			if (options.applyBlur) {
				const F amount = options.blurIntensity * (1.0f - 0.75f * edge);
				color.r += (blurred.r - color.r) * amount;
				color.g += (blurred.g - color.g) * amount;
				color.b += (blurred.b - color.b) * amount;
			}
			if (options.applyFringing) {
				const F amount = 0.11f * edge;
				color.r += (right.r - color.r) * amount;
				color.g += (center.g - color.g) * amount;
				color.b += (left.b - color.b) * amount;
			}
			if constexpr (PixelSpan == 2) {
				// Match the GPU's RGBA8 signal without materializing a surface.
				color.r = linear(signalByte(color.r));
				color.g = linear(signalByte(color.g));
				color.b = linear(signalByte(color.b));
				edge = linear(signalByte(edge));
			}
		}

		return Signal{color, edge};
	}

	template<typename Word>
	void draw(i32 x, i32 sourceX) const {
		constexpr i32 lanes = sizeof(Word) / sizeof(u32);
		auto [color, edge] = readSignal<Word>(sourceX);
		using F = decltype(edge);
		const F lum = luminance(color);
		const F lit = beamLight(lum);
		const F beamWeight = (1.0f - edge) * lit;
		const F scanline = options.applyScanlines ? (0.036f + 0.028f * lum) * beamWeight : F{};
		F grille = options.applyAperture ? (0.04f - 0.025f * lum) * beamWeight : F{};
		if constexpr (PixelSpan == 1 && lanes == 4) grille *= F{1.0f, -1.0f, 1.0f, -1.0f};
		const F glow = options.applyGlow ? lum * lit : F{};
		const F grain = options.noiseIntensity * (1.0f - 0.8f * lum) * lit;
		const F red = options.glowColor[0] * glow;
		const F green = options.glowColor[1] * glow;
		const F blue = options.glowColor[2] * glow;

		for (i32 dy = 0; dy < PixelSpan; ++dy) {
			const F beam = 1.0f + (((y + dy) & 1) ? -scanline : scanline);
			const Word samples = options.applyNoise
				? loadGrain<Word, PixelSpan>(noise[dy], (noiseX + x) & (NOISE_WIDTH - 1u)) : Word{};
			Word columns[PixelSpan];
			for (i32 dx = 0; dx < PixelSpan; ++dx) {
				F gain = beam;
				if (options.applyNoise) {
					const Word level = (samples >> (8 * dx)) & 255;
					gain += (linear(level) - 0.5f) * grain;
				}
				const F strength = ((x + dx) & 1) ? -grille : grille;
				const F scale = lit * gain;
				const Word r = signalByte((color.r * (1.0f + strength) + red) * scale);
				const Word g = signalByte((color.g * (1.0f - strength) + green) * scale);
				const Word b = signalByte((color.b * (1.0f + strength) + blue) * scale);
				columns[dx] = (r << 16) | (g << 8) | b | 0xff000000u;
			}
			u32* dst = target + dy * stride + x;
			if constexpr (lanes == 1 || PixelSpan == 1) {
				std::memcpy(dst, columns, sizeof(columns));
			} else {
				const auto& a = columns[0];
				const auto& b = columns[1];
				const Word lo{a[0], b[0], a[1], b[1]};
				const Word hi{a[2], b[2], a[3], b[3]};
				std::memcpy(dst, &lo, sizeof(lo));
				std::memcpy(dst + 4, &hi, sizeof(hi));
			}
		}
	}
};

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
	const auto noise = state.options.applyNoise ? noiseTextureBytes() : std::span<const u8>{};
	const u32 noiseX = state.noisePhase & (NOISE_WIDTH - 1u);
	const u32 noiseY = state.noisePhase / NOISE_WIDTH;
	for (i32 y = 0; y < height; y += PixelSpan) {
		const i32 sourceY = PixelSpan == 2 ? y / 2 : static_cast<i32>((y + 0.5f) * stepY);
		BeamRow<PixelSpan> row{state.options, frame.data.data() + sourceY * frame.width, frame.width,
			dst + y * stride, stride, y, noiseX, {}};
		if (state.options.applyNoise) {
			for (i32 dy = 0; dy < PixelSpan; ++dy)
				row.noise[dy] = noise.data() + ((noiseY + y + dy) & (NOISE_HEIGHT - 1u)) * NOISE_WIDTH;
		}

		// Only the interior has consecutive left, centre and right spans.
		constexpr i32 lanes = sizeof(PixelBlock) / sizeof(u32);
		i32 x = 0;
		if (lanes > 1 && width == frame.width * PixelSpan) {
			row.template draw<u32>(0, 0);
			x = PixelSpan;
			for (; x + lanes * PixelSpan < width; x += lanes * PixelSpan)
				row.template draw<PixelBlock>(x, x / PixelSpan);
		}
		for (; x < width; x += PixelSpan) {
			const i32 sourceX = PixelSpan == 2 ? x / 2 : static_cast<i32>((x + 0.5f) * stepX);
			row.template draw<u32>(x, sourceX);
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
