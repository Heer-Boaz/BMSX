#include "render/backend/software/gx_gpu_blocks.h"

#include "render/backend/software/gx_gpu_block_lanes.h"
#include "render/backend/software/gx_gpu_sprite.h"
#include "render/backend/software/gx_gpu_state.h"
#include "render/backend/software/gx_gpu_vram.h"

#include <algorithm>
#include <utility>

namespace bmsx {

#if defined(BMSX_PLATFORM_SNESMINI)
static_assert(offsetof(GxGpuRenderBlock, samples) == 0 && offsetof(GxGpuRenderBlock, addresses) == 0);
extern "C" void bmsx_gx_texture4(GxGpuRenderBlock*, u32, const u8*, const u16*);
extern "C" void bmsx_gx_texture8(GxGpuRenderBlock*, u32, const u8*, const u16*);
extern "C" void bmsx_gx_sprite8(GxGpuRenderBlock*, u32, const u16*, const u8*);
extern "C" void bmsx_gx_texture16(GxGpuRenderBlock*, u32, const u16*);
#endif

void GxGpuBlockBuffer::flush(GxGpuSoftwareState& software) {
	if (count == 0) return;
	handler->texture(software);
	handler->shade(software);
	handler->blend(software);
	count = 0;
}

void GxGpuBlockBuffer::select(GxGpuSoftwareState& software, const GxGpuBlockStages& next, u32 flatColor, u32 maskBitMode) {
	const u16 nextMask = gxGpuMaskBitSetWhileDrawing(maskBitMode) ? 0x8000u : 0u;
	if (handler != &next || color != flatColor || mask != nextMask) {
		flush(software);
		handler = &next;
		color = flatColor;
		mask = nextMask;
	}
}

namespace {

#if defined(__ARM_NEON) || defined(__SSE2__)
using namespace gx_gpu_block_detail;
#endif

void noStage(GxGpuSoftwareState&) {}

// Spans start on eight-word boundaries so neither edge can overrun physical
// VRAM. A single block can contain both the left and right clipping mask.
template<bool Textured, bool Shaded, bool Dither, bool Swizzled, bool Direct>
void setupTriangleBlocks(GxGpuSoftwareState& software) {
	auto& queue = software.blocks;
	const auto& spans = software.triangle;
	const auto& cache = software.textureCache;
	const auto& dx = spans.dx;
	const u32 maskX = cache.andX, maskY = cache.andY;
	const u32 origin = cache.directX, pitch = cache.directStride;
	for (u32 row = 0; row < spans.count; ++row) {
		const auto& edge = spans.edges[row];
		const u32 length = edge.blocks;
		const u32 x = edge.left & ~7u;
		const u32 y = edge.y;
		const u32 target = static_cast<u32>(gxGpuSoftwareVramIndex(software, x, y));
		auto* blocks = Direct ? queue.data.data() : queue.reserve(software, length);
		const auto& attr = spans.uvrg[row];
#if defined(__ARM_NEON) || defined(__SSE2__)
		AttributeLanes u(attr[0], dx[0]), v(attr[1], dx[1]);
		AttributeLanes r(attr[2], dx[2]), g(attr[3], dx[3]), b(spans.blue[row], spans.blueDx);
		const auto dither = ditherLanes(x, y);
#endif
		u32 drawMask = (1u << (edge.left & 7u)) - 1u;
		for (u32 i = 0; i < length; ++i) {
			if constexpr (!Textured) {
				if (i + 1 == length) drawMask |= edge.rightMask;
			}
			const u32 offset = target + i * GX_GPU_BLOCK_PIXELS;
			auto& block = blocks[Direct ? 0u : i];
			if constexpr (!Direct) {
				block.target = offset;
				block.drawMask = drawMask;
			}
#if defined(__ARM_NEON) || defined(__SSE2__)
			if constexpr (Textured) {
				if constexpr (Swizzled) {
					storeBlockTile(block.samples, u.next(maskX), v.next(maskY));
				} else {
					storeBlockAddresses(block.addresses, u.next(maskX), v.next(maskY), origin, pitch);
				}
				if constexpr (Shaded) {
#if defined(__ARM_NEON)
					vst1_u8(block.colors[0], vmovn_u16(r.next()));
					vst1_u8(block.colors[1], vmovn_u16(g.next()));
					vst1_u8(block.colors[2], vmovn_u16(b.next()));
#else
					const PixelLanes color[3] = {r.next(255), g.next(255), b.next(255)};
					for (u32 c = 0; c < 3; ++c) {
						_mm_storel_epi64(reinterpret_cast<__m128i*>(block.colors[c]), _mm_packus_epi16(color[c], color[c]));
					}
#endif
				}
			} else {
				const auto color = packChannels(
					colorChannel5<Dither>(r.next(255), dither),
					colorChannel5<Dither>(g.next(255), dither),
					colorChannel5<Dither>(b.next(255), dither));
				const auto keep = blockMask(drawMask);
				if constexpr (Direct) {
					writeBlock<false, false>(software.vram.data() + offset, color, keep, queue.mask, drawMask);
				} else {
#if defined(__ARM_NEON)
					vst1q_u16(block.samples, keep);
					vst1q_u16(block.pixels, color);
#else
					_mm_store_si128(reinterpret_cast<__m128i*>(block.samples), keep);
					_mm_store_si128(reinterpret_cast<__m128i*>(block.pixels), color);
#endif
				}
			}
#else
			for (u32 lane = 0; lane < GX_GPU_BLOCK_PIXELS; ++lane) {
				const u32 pos = i * GX_GPU_BLOCK_PIXELS + lane;
				const u32 dither = Dither ? gxGpuSoftwareDitherOffset(x + pos, y) : 0u;
				const auto byte = [pos](u32 base, u32 step) {
					return ((base + pos * step) >> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & 255u;
				};
				if constexpr (Textured) {
					const u32 u = byte(attr[0], dx[0]) & maskX;
					const u32 v = byte(attr[1], dx[1]) & maskY;
					if constexpr (Swizzled) block.samples[lane] = gxGpuSoftwareTextureOffset(u, v);
					else block.addresses[lane] = ((origin + u) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u)) + v * pitch;
					if constexpr (Shaded) {
						block.colors[0][lane] = byte(attr[2], dx[2]);
						block.colors[1][lane] = byte(attr[3], dx[3]);
						block.colors[2][lane] = byte(spans.blue[row], spans.blueDx);
					}
				} else {
					const u32 r = std::min(byte(attr[2], dx[2]) + dither, 255u);
					const u32 g = std::min(byte(attr[3], dx[3]) + dither, 255u);
					const u32 b = std::min(byte(spans.blue[row], spans.blueDx) + dither, 255u);
					const u16 pixel = (r >> 3u) | ((g >> 3u) << 5u) | ((b >> 3u) << 10u);
					const bool keep = (drawMask & (1u << lane)) != 0;
					if constexpr (Direct) {
						if (!keep) software.vram[offset + lane] = pixel | queue.mask;
					} else {
						block.samples[lane] = keep ? 0xffffu : 0u;
						block.pixels[lane] = pixel;
					}
				}
			}
#endif
			drawMask = 0;
		}
		if constexpr (Textured) blocks[length - 1].drawMask |= edge.rightMask;
	}
}

// Eight arbitrary addresses need scalar loads on ARMv7. Keep the loads in
// their own pass rather than extracting the lanes immediately after setup.
template<class Address, class Sample>
void gatherBlock(u16* pixels, const Address* offsets, Sample sample) {
	const u16 a = sample(offsets[0]), b = sample(offsets[1]), c = sample(offsets[2]), d = sample(offsets[3]);
	const u16 e = sample(offsets[4]), f = sample(offsets[5]), g = sample(offsets[6]), h = sample(offsets[7]);
	pixels[0] = a; pixels[1] = b; pixels[2] = c; pixels[3] = d;
	pixels[4] = e; pixels[5] = f; pixels[6] = g; pixels[7] = h;
}

void textureDirectBlocks(GxGpuSoftwareState& software) {
	auto& queue = software.blocks;
	const auto* pixels = software.textureCache.direct;
#if defined(BMSX_PLATFORM_SNESMINI)
	bmsx_gx_texture16(queue.data.data(), queue.count, pixels);
#else
	for (u32 i = 0, count = queue.count; i < count; ++i) {
		auto& block = queue.data[i];
		gatherBlock(block.samples, block.addresses, [pixels](u32 offset) { return pixels[offset]; });
	}
#endif
}

template<u32 Mode>
void textureIndexedBlocks(GxGpuSoftwareState& software) {
	auto& queue = software.blocks;
	const auto* indices = software.textureCache.indices;
	const auto* clut = software.textureCache.clut;
#if defined(BMSX_PLATFORM_SNESMINI)
	if constexpr (Mode == GX_GPU_TEXTURE_MODE_PALETTE4) {
		bmsx_gx_texture4(queue.data.data(), queue.count, indices, clut);
	} else {
		bmsx_gx_texture8(queue.data.data(), queue.count, indices, clut);
	}
#else
#if defined(__ARM_NEON)
	if constexpr (Mode == GX_GPU_TEXTURE_MODE_PALETTE4) {
		const auto palette = vld2q_u8(reinterpret_cast<const u8*>(clut));
		const uint8x8x2_t low = {{vget_low_u8(palette.val[0]), vget_high_u8(palette.val[0])}};
		const uint8x8x2_t high = {{vget_low_u8(palette.val[1]), vget_high_u8(palette.val[1])}};
		for (u32 i = 0, count = queue.count; i < count; ++i) {
			u16* uv = queue.data[i].samples;
			const uint8x8_t index = {
				indices[uv[0]], indices[uv[1]], indices[uv[2]], indices[uv[3]],
				indices[uv[4]], indices[uv[5]], indices[uv[6]], indices[uv[7]],
			};
			const uint8x8x2_t words = {{vtbl2_u8(low, index), vtbl2_u8(high, index)}};
			vst2_u8(reinterpret_cast<u8*>(uv), words);
		}
		return;
	}
#endif
	for (u32 i = 0, count = queue.count; i < count; ++i) {
		auto* samples = queue.data[i].samples;
		gatherBlock(samples, samples, [indices, clut](u32 tile) { return clut[indices[tile]]; });
	}
#endif
}

// A modulated texel only needs a separate output pass for arithmetic
// blending. The same destination load already covers E6 in an opaque draw.
template<bool Shaded, bool Dither, bool Blend, bool Check>
void shadeBlocks(GxGpuSoftwareState& software) {
	auto& queue = software.blocks;
	const u32 color = queue.color;
	const u32 count = queue.count;
	const u16 mask = queue.mask;
	u16* const vram = software.vram.data();
	for (u32 i = 0; i < count; ++i) {
		auto& block = queue.data[i];
#if defined(__ARM_NEON) || defined(__SSE2__)
#if defined(__ARM_NEON)
		const auto texture = vld1q_u16(block.samples);
#else
		const auto texture = _mm_load_si128(reinterpret_cast<const __m128i*>(block.samples));
#endif
		const auto dither = ditherLanes(0, block.target >> 10u);
		const auto channel = [&](u32 c) {
#if defined(__ARM_NEON)
			const auto gain = Shaded ? vmovl_u8(vld1_u8(block.colors[c])) : vdupq_n_u16((color >> (c * 8u)) & 255u);
#else
			const auto gain = Shaded
				? _mm_unpacklo_epi8(_mm_loadl_epi64(reinterpret_cast<const __m128i*>(block.colors[c])), _mm_setzero_si128())
				: _mm_set1_epi16((color >> (c * 8u)) & 255u);
#endif
			return modulatedChannel5<Dither>(channelOf(texture, c), gain, dither);
		};
		const auto rgb = packChannels(channel(0), channel(1), channel(2));
#if defined(__ARM_NEON)
		const auto pixels = vsriq_n_u16(texture, vshlq_n_u16(rgb, 1), 1);
#else
		const auto pixels = _mm_or_si128(rgb, _mm_and_si128(texture, _mm_set1_epi16(-32768)));
#endif
		if constexpr (Blend) {
#if defined(__ARM_NEON)
			vst1q_u16(block.pixels, pixels);
#else
			_mm_store_si128(reinterpret_cast<__m128i*>(block.pixels), pixels);
#endif
		} else {
			writeBlock<true, Check>(vram + block.target, pixels, textureMask(block.drawMask, texture), mask, block.drawMask);
		}
#else
		u16 shaded[GX_GPU_BLOCK_PIXELS];
		for (u32 lane = 0; lane < GX_GPU_BLOCK_PIXELS; ++lane) {
			const u32 texture = block.samples[lane];
			const u32 dither = Dither ? gxGpuSoftwareDitherOffset(lane, block.target >> 10u) : 0u;
			u16 pixel = texture & 0x8000u;
			for (u32 c = 0; c < 3; ++c) {
				const u32 gain = Shaded ? block.colors[c][lane] : (color >> (c * 8u)) & 255u;
				const u32 channel = (texture >> (c * 5u)) & 31u;
				pixel |= gxGpuSoftwareTextureModulationChannel5(channel, gain, dither) << (c * 5u);
			}
			if constexpr (Blend) {
				shaded[lane] = pixel;
			} else if (texture != 0 && !(block.drawMask & (1u << lane))) {
				u16& dst = vram[block.target + lane];
				if (!Check || !(dst & 0x8000u)) dst = pixel | mask;
			}
		}
		if constexpr (Blend) std::copy_n(shaded, GX_GPU_BLOCK_PIXELS, block.pixels);
#endif
	}
}

// A raw texture skips shading altogether. Compose coverage, zero texels,
// destination protection and optional STP blending at the final write.
template<bool Textured, bool Raw, bool Blend, u32 Mode, bool Check>
void blendBlocks(GxGpuSoftwareState& software) {
	const auto& queue = software.blocks;
	const u32 count = queue.count;
	const u16 mask = queue.mask;
	u16* const vram = software.vram.data();
	for (u32 i = 0; i < count; ++i) {
		const auto& block = queue.data[i];
		const auto* pixels = Raw ? block.samples : block.pixels;
		u16* target = vram + block.target;
#if defined(__ARM_NEON)
		const auto dst = vld1q_u16(target);
		const auto src = vld1q_u16(pixels);
		const auto msb = vdupq_n_u16(0x8000u);
		auto keep = vld1q_u16(block.samples);
		if constexpr (Textured) keep = textureMask(block.drawMask, keep);
		if constexpr (Check) keep = vorrq_u16(keep, vtstq_u16(dst, msb));
		auto output = src;
		if constexpr (Blend) {
			output = blendRgb555<Mode>(src, dst);
			if constexpr (Textured) output = vbslq_u16(vtstq_u16(src, msb), vorrq_u16(output, msb), src);
		}
		output = vorrq_u16(output, vdupq_n_u16(mask));
		vst1q_u16(target, vbslq_u16(keep, dst, output));
#elif defined(__SSE2__)
		const auto dst = _mm_loadu_si128(reinterpret_cast<const __m128i*>(target));
		const auto src = _mm_load_si128(reinterpret_cast<const __m128i*>(pixels));
		auto keep = _mm_load_si128(reinterpret_cast<const __m128i*>(block.samples));
		if constexpr (Textured) keep = textureMask(block.drawMask, keep);
		if constexpr (Check) keep = _mm_or_si128(keep, _mm_srai_epi16(dst, 15));
		auto output = src;
		if constexpr (Blend) {
			output = blendRgb555<Mode>(src, dst);
			if constexpr (Textured) {
				const auto transparent = _mm_srai_epi16(src, 15);
				output = _mm_or_si128(_mm_and_si128(transparent, _mm_or_si128(output, _mm_set1_epi16(-32768))),
					_mm_andnot_si128(transparent, src));
			}
		}
		output = _mm_or_si128(output, _mm_set1_epi16(mask));
		_mm_storeu_si128(reinterpret_cast<__m128i*>(target),
			_mm_or_si128(_mm_and_si128(keep, dst), _mm_andnot_si128(keep, output)));
#else
		for (u32 lane = 0; lane < GX_GPU_BLOCK_PIXELS; ++lane) {
			const bool keep = Textured ? block.samples[lane] == 0 || (block.drawMask & (1u << lane)) : block.samples[lane] != 0;
			const u32 dst = target[lane];
			if (keep || (Check && (dst & 0x8000u))) continue;
			u32 pixel = pixels[lane];
			if (Blend && (!Textured || (pixel & 0x8000u))) {
				pixel = gxGpuSoftwareBlendRgb555(pixel, dst, Mode) | (pixel & 0x8000u);
			}
			target[lane] = pixel | mask;
		}
#endif
	}
}

// 4-bit lookups run in setup using a vector table. 8-bit indices occupy
// the unused red plane until this pass can issue the palette loads together.
void textureSpriteBlocks8(GxGpuSoftwareState& software) {
	auto& queue = software.blocks;
	const u16* clut = software.textureCache.clut;
#if defined(BMSX_PLATFORM_SNESMINI)
	bmsx_gx_sprite8(queue.data.data(), queue.count, clut, queue.data[0].colors[0]);
#else
	for (u32 i = 0, count = queue.count; i < count; ++i) {
		auto& block = queue.data[i];
		for (u32 lane = 0; lane < GX_GPU_BLOCK_PIXELS; ++lane) {
			block.samples[lane] = clut[block.colors[0][lane]];
		}
	}
#endif
}

// Only polygons have interpolation and dither bits. All other state indexes
// the same output stages for both primitives, without duplicating kernels.
template<u32 State, bool Sprite>
constexpr auto blockHandler() {
	constexpr bool textured = State & GX_BLOCK_TEXTURE;
	constexpr bool blend = State & GX_BLOCK_BLEND;
	constexpr bool check = State & GX_BLOCK_CHECK_MASK;
	constexpr bool direct = !blend && !check;
	constexpr bool modulate = State & GX_BLOCK_MODULATE;
	constexpr bool shaded = (State & GX_BLOCK_SHADE) && (!textured || modulate);
	constexpr bool dither = (State & GX_BLOCK_DITHER) && (!textured || modulate);
	constexpr u32 mode = (State >> GX_BLOCK_TEXTURE_SHIFT) & 3u;
	constexpr u32 blendMode = blend ? (State >> GX_BLOCK_BLEND_SHIFT) & 3u : 0u;
	GxGpuBlockStages output{noStage, noStage, noStage};
	constexpr bool raw = textured && !modulate;
	if constexpr (textured && modulate) output.shade = shadeBlocks<shaded, dither, blend, !blend && check>;
	if constexpr (blend || raw || (!textured && check)) output.blend = blendBlocks<textured, raw, blend, blendMode, check>;
	if constexpr (Sprite) {
		using namespace gx_gpu_block_detail;
		GxGpuSpriteSetup setup;
		if constexpr (!textured) setup = direct ? fillSprite : setupSolidSprite;
		else if constexpr (mode == GX_GPU_TEXTURE_MODE_PALETTE4) setup = setupIndexedSprite<true>;
		else if constexpr (mode == GX_GPU_TEXTURE_MODE_PALETTE8) {
			setup = setupIndexedSprite<false>;
			output.texture = textureSpriteBlocks8;
		} else setup = setupDirectSprite;
		return GxGpuBlockHandler<GxGpuSpriteSetup>{setup, output};
	} else {
		constexpr bool swizzle = textured && mode < GX_GPU_TEXTURE_MODE_DIRECT16;
		if constexpr (textured) output.texture = swizzle ? textureIndexedBlocks<mode> : textureDirectBlocks;
		return GxGpuBlockHandler<GxGpuBlockStage>{
			setupTriangleBlocks<textured, shaded && textured, dither, swizzle, direct && !textured>,
			output,
		};
	}
}

template<bool Sprite, size_t... I>
constexpr auto blockHandlers(std::index_sequence<I...>) {
	return std::array<decltype(blockHandler<0, Sprite>()), sizeof...(I)>{blockHandler<I, Sprite>()...};
}

} // namespace

const std::array<GxGpuBlockHandler<GxGpuBlockStage>, GX_BLOCK_STATES> gxGpuTriangleHandlers =
	blockHandlers<false>(std::make_index_sequence<GX_BLOCK_STATES>{});
const std::array<GxGpuBlockHandler<GxGpuSpriteSetup>, GX_SPRITE_BLOCK_STATES> gxGpuSpriteHandlers =
	blockHandlers<true>(std::make_index_sequence<GX_SPRITE_BLOCK_STATES>{});

} // namespace bmsx
