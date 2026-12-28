#pragma once

#include "render/backend/gx_gpu_render_rules.h"
#include "render/backend/software/gx_gpu_texture_cache.h"

#if defined(__ARM_NEON)
#include <arm_neon.h>
#elif defined(__SSE2__)
#include <emmintrin.h>
#endif

namespace bmsx {

// Direct colors address VRAM words. Indexed textures address byte tiles in
// the active page. Window OR bits have already been folded into the bases.
template<u32 TextureMode>
inline u32 sampleGxGpuSoftwareTexture(const GxGpuSoftwareTextureCache& texture, u32 u, u32 v) {
	u &= texture.andX;
	v &= texture.andY;
	if constexpr (TextureMode == GX_GPU_TEXTURE_MODE_DIRECT16) {
		return texture.direct[v * texture.directStride + ((texture.directX + u) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u))];
	} else {
		return texture.clut[texture.indices[gxGpuSoftwareTextureOffset(u, v)]];
	}
}

template<u32 TextureMode>
struct GxGpuSoftwareRectangleTexture {
	const GxGpuSoftwareTextureCache& source;
	i32 uStep;
#if defined(__ARM_NEON)
	uint8x8x2_t low;
	uint8x8x2_t high;
#endif

	GxGpuSoftwareRectangleTexture(const GxGpuSoftwareTextureCache& source, i32 uStep)
		: source(source), uStep(uStep) {
#if defined(__ARM_NEON)
		if constexpr (TextureMode == GX_GPU_TEXTURE_MODE_PALETTE4) {
			const auto bytes = vld2q_u8(reinterpret_cast<const u8*>(source.clut));
			low = {{vget_low_u8(bytes.val[0]), vget_high_u8(bytes.val[0])}};
			high = {{vget_low_u8(bytes.val[1]), vget_high_u8(bytes.val[1])}};
		}
#endif
	}
};

template<u32 TextureMode>
struct GxGpuSoftwareRectangleTexels {
	const GxGpuSoftwareRectangleTexture<TextureMode>& texture;
	i32 u;
	i32 v;

	u32 operator()() {
		const i32 coord = u;
		u += texture.uStep;
		return sampleGxGpuSoftwareTexture<TextureMode>(texture.source, coord, v);
	}

#if defined(__ARM_NEON) || defined(__SSE2__)
	auto fetch8() {
		const auto& source = texture.source;
		const u32 coord = static_cast<u32>(u) & source.andX;
		const u32 y = static_cast<u32>(v) & source.andY;
		if (texture.uStep == 1) {
			if constexpr (TextureMode == GX_GPU_TEXTURE_MODE_DIRECT16) {
				const u32 x = (source.directX + coord) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u);
				if (source.andX == 255u && coord <= 248u && x + 8u <= source.directStride) {
					const auto* pixels = source.direct + y * source.directStride + x;
					u += 8;
#if defined(__ARM_NEON)
					return vld1q_u16(pixels);
#else
					return _mm_loadu_si128(reinterpret_cast<const __m128i*>(pixels));
#endif
				}
			} else if ((coord & 7u) == 0u || ((source.andX & 8u) && (coord & 15u) <= 8u)) {
				const auto* indices = source.indices + gxGpuSoftwareTextureOffset(coord, y);
				u += 8;
#if defined(__ARM_NEON)
				if constexpr (TextureMode == GX_GPU_TEXTURE_MODE_PALETTE4) {
					const auto offsets = vld1_u8(indices);
					const auto colors = vzip_u8(vtbl2_u8(texture.low, offsets), vtbl2_u8(texture.high, offsets));
					return vreinterpretq_u16_u8(vcombine_u8(colors.val[0], colors.val[1]));
				} else {
					alignas(16) u16 samples[8];
					for (u32 lane = 0u; lane < 8u; ++lane) samples[lane] = source.clut[indices[lane]];
					return vld1q_u16(samples);
				}
#else
				const auto* clut = source.clut;
				return _mm_setr_epi16(clut[indices[0]], clut[indices[1]], clut[indices[2]], clut[indices[3]],
					clut[indices[4]], clut[indices[5]], clut[indices[6]], clut[indices[7]]);
#endif
			}
		}
		alignas(16) u16 samples[8];
		for (u16& sample : samples) sample = static_cast<u16>((*this)());
#if defined(__ARM_NEON)
		return vld1q_u16(samples);
#else
		return _mm_load_si128(reinterpret_cast<const __m128i*>(samples));
#endif
	}
#endif
};

} // namespace bmsx
