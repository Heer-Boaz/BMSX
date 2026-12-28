#include "render/backend/software/gx_gpu_blocks.h"

#include "render/backend/software/gx_gpu_block_lanes.h"
#include "render/backend/software/gx_gpu_state.h"
#include "render/backend/software/gx_gpu_vram.h"

#include <algorithm>
#include <cstring>
#include <utility>

namespace bmsx {

#if defined(BMSX_PLATFORM_SNESMINI)
static_assert(offsetof(GxGpuRenderBlock, samples) == 0 && offsetof(GxGpuRenderBlock, addresses) == 0);
static_assert(offsetof(GxGpuRenderBlock, colors) == 32 && offsetof(GxGpuRenderBlock, drawMask) == 56
	&& offsetof(GxGpuRenderBlock, target) == 60);
static_assert(GX_GPU_BLOCK_BATCH == 64 && offsetof(GxGpuBlockBuffer, data) == 0
	&& offsetof(GxGpuBlockBuffer, count) == 8196);
static_assert(GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS == 12 && GX_GPU_VRAM_X_ADDRESS_PERIOD == 1024);
static_assert(sizeof(GxGpuTriangleSpan) == 6 && offsetof(GxGpuTriangleSpan, left) == 0
	&& offsetof(GxGpuTriangleSpan, right) == 2 && offsetof(GxGpuTriangleSpan, y) == 4);
static_assert(offsetof(GxGpuTriangleSpans, edges) == 0 && offsetof(GxGpuTriangleSpans, uvrg) == 3072
	&& offsetof(GxGpuTriangleSpans, blue) == 11264 && offsetof(GxGpuTriangleSpans, dx) == 13312
	&& offsetof(GxGpuTriangleSpans, blueDx) == 13328 && offsetof(GxGpuTriangleSpans, count) == 13336);
extern "C" void bmsx_gx_setup_indexed(GxGpuSoftwareState&, GxGpuBlockBuffer&, const GxGpuTriangleSpans&, u32, uint32x4_t);
extern "C" void bmsx_gx_setup_direct(GxGpuSoftwareState&, GxGpuBlockBuffer&, const GxGpuTriangleSpans&, u32, uint32x4_t);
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

#if defined(BMSX_PLATFORM_SNESMINI)
// Pass only the selected texture's address registers, not the cache layout.
// Both kernels produce the same color and coverage planes as the other hosts.
template<bool Swizzled>
void setupGouraudTextureBlocks(GxGpuSoftwareState& software) {
	const auto& cache = software.textureCache;
	const uint32x4_t texture{cache.directX, cache.directStride, cache.andX, cache.andY};
	constexpr auto setup = Swizzled ? bmsx_gx_setup_indexed : bmsx_gx_setup_direct;
	setup(software, software.blocks, software.triangle, software.vramWordMask, texture);
}
#endif

// gpu_neon's flat direct setup starts at the first covered word. As in
// DuckStation, fold the E6 test into the store instead of staging a row
// of identical source blocks just to check the destination.
template<bool Check>
void setupOpaqueTriangle(GxGpuSoftwareState& software) {
	const auto& spans = software.triangle;
	const u16 word = spans.solid | software.blocks.mask;
	constexpr u16 check = Check ? 0x8000u : 0u;
#if defined(__ARM_NEON) || defined(__SSE2__)
	const auto pixels = splatWord(word);
#endif
	u16* const vram = software.vram.data();
	for (u32 row = 0, count = spans.count; row < count; ++row) {
		const auto edge = spans.edges[row];
		if (edge.left == edge.right) continue;
		u16* target = vram + gxGpuSoftwareVramIndex(software, edge.left, edge.y);
		const u32 width = edge.right - edge.left;
#if defined(__ARM_NEON) || defined(__SSE2__)
		u16* const end = target + (width & ~(GX_GPU_BLOCK_PIXELS - 1u));
		for (; target != end; target += GX_GPU_BLOCK_PIXELS) {
			writeBlock<false, false, 0>(target, pixels, PixelLanes{}, check, PixelLanes{}, 0u);
		}
		const u32 tail = width & (GX_GPU_BLOCK_PIXELS - 1u);
		if (!tail) continue;
		if constexpr (Check) {
			// Shift the last vector back at the physical right edge so
			// even an unaligned 1..7 word tail stays on its own VRAM row.
			constexpr u32 last = GX_GPU_VRAM_X_ADDRESS_PERIOD - GX_GPU_BLOCK_PIXELS;
			const u32 x = edge.right - tail;
			const u32 shift = x > last ? x - last : 0u;
			const u32 keep = 0xffu ^ (((1u << tail) - 1u) << shift);
			writeBlock<false, false, 0>(target - shift, pixels, blockMask(keep), check, PixelLanes{}, keep);
		} else {
			// gpu_neon writes 4/2/1 pixels without reading the framebuffer.
			const u32 pair = word | (static_cast<u32>(word) << 16u);
			if (tail & 4u) {
				std::memcpy(target, &pair, sizeof(pair));
				std::memcpy(target + 2, &pair, sizeof(pair));
				target += 4;
			}
			if (tail & 2u) {
				std::memcpy(target, &pair, sizeof(pair));
				target += 2;
			}
			if (tail & 1u) *target = word;
		}
#else
		for (u32 i = 0; i < width; ++i) gxGpuSoftwareWriteRgb555(target[i], word, false, 0u, check, 0u);
#endif
	}
}

// Spans start on eight-word boundaries so neither edge can overrun physical
// VRAM. A single block can contain both the left and right clipping mask.
template<bool Textured, bool Shaded, bool Dither, bool Swizzled, bool Direct, bool Check>
void setupTriangleBlocks(GxGpuSoftwareState& software) {
	auto& queue = software.blocks;
	const auto& spans = software.triangle;
	const auto& cache = software.textureCache;
	const auto& dx = spans.dx;
	const u32 maskX = cache.andX, maskY = cache.andY;
	const u32 origin = cache.directX, pitch = cache.directStride;
	constexpr bool flat = !Textured && !Shaded;
	constexpr u16 check = Check ? 0x8000u : 0u;
	const u16 solid = flat ? spans.solid : 0u;
#if defined(__ARM_NEON) || defined(__SSE2__)
	const auto mask = splatWord(queue.mask);
#endif
	for (u32 row = 0; row < spans.count; ++row) {
		const auto& edge = spans.edges[row];
		if (edge.left == edge.right) continue;
		const u32 x = edge.left & ~7u;
		const u32 y = edge.y;
		const u32 target = static_cast<u32>(gxGpuSoftwareVramIndex(software, x, y));
		const u32 length = (edge.right - x + 7u) >> 3u;
		const u32 rightMask = gxGpuBlockRightMask(edge.right);
		auto* blocks = Direct ? queue.data.data() : queue.reserve(software, length);
		u32 drawMask = (1u << (edge.left & 7u)) - 1u;
		if constexpr (flat) {
			for (u32 i = 0; i < length; ++i) {
				if (i + 1 == length) drawMask |= rightMask;
				auto& block = blocks[i];
				block.target = target + i * GX_GPU_BLOCK_PIXELS;
				block.drawMask = drawMask;
				std::fill_n(block.pixels, GX_GPU_BLOCK_PIXELS, solid);
				drawMask = 0;
			}
			continue;
		}
		const auto& attr = spans.uvrg[row];
#if defined(__ARM_NEON) || defined(__SSE2__)
		AttributeLanes u(attr[0], dx[0]), v(attr[1], dx[1]);
		AttributeLanes r(attr[2], dx[2]), g(attr[3], dx[3]), b(spans.blue[row], spans.blueDx);
		const auto dither = ditherLanes(x, y);
#endif
		for (u32 i = 0; i < length; ++i) {
			if constexpr (!Textured) {
				if (i + 1 == length) drawMask |= rightMask;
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
				if constexpr (Direct) {
					writeBlock<false, false, 0>(software.vram.data() + offset, color, blockMask(drawMask), check, mask, drawMask);
				} else {
#if defined(__ARM_NEON)
					vst1q_u16(block.pixels, color);
#else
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
					const u16 pixel = gxGpuSoftwareShadeRgb555(
						byte(attr[2], dx[2]), byte(attr[3], dx[3]), byte(spans.blue[row], spans.blueDx), dither);
					const bool keep = (drawMask & (1u << lane)) != 0;
					if constexpr (Direct) {
						if (!keep) gxGpuSoftwareWriteRgb555(software.vram[offset + lane], pixel, false, 0u, check, queue.mask);
					} else {
						block.pixels[lane] = pixel;
					}
				}
			}
#endif
			drawMask = 0;
		}
		if constexpr (Textured) blocks[length - 1].drawMask |= rightMask;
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
#if defined(__ARM_NEON) || defined(__SSE2__)
	const auto mask = splatWord(queue.mask);
#else
	const u16 mask = queue.mask;
#endif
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
		const auto gain = [&](u32 c) {
#if defined(__ARM_NEON)
			return Shaded ? vld1_u8(block.colors[c]) : vdup_n_u8(color >> (c * 8u));
#else
			return Shaded
				? _mm_unpacklo_epi8(_mm_loadl_epi64(reinterpret_cast<const __m128i*>(block.colors[c])), _mm_setzero_si128())
				: _mm_set1_epi16((color >> (c * 8u)) & 255u);
#endif
		};
		const auto pixels = modulateTexture<Dither>(texture, gain(0), gain(1), gain(2), dither);
		if constexpr (Blend) {
#if defined(__ARM_NEON)
			vst1q_u16(block.pixels, pixels);
#else
			_mm_store_si128(reinterpret_cast<__m128i*>(block.pixels), pixels);
#endif
		} else {
			writeBlock<true, false, 0>(vram + block.target, pixels, textureMask(blockMask(block.drawMask), texture), Check ? 0x8000u : 0u, mask, block.drawMask);
		}
#else
		u16 shaded[GX_GPU_BLOCK_PIXELS];
		for (u32 lane = 0; lane < GX_GPU_BLOCK_PIXELS; ++lane) {
			const u32 texture = block.samples[lane];
			const u32 dither = Dither ? gxGpuSoftwareDitherOffset(lane, block.target >> 10u) : 0u;
			const u32 rgb = Shaded
				? block.colors[0][lane] | (block.colors[1][lane] << 8u) | (block.colors[2][lane] << 16u)
				: color;
			const u16 pixel = gxGpuSoftwareModulateTexture(texture, rgb, dither);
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
#if defined(__ARM_NEON) || defined(__SSE2__)
	const auto mask = splatWord(queue.mask);
#else
	const u16 mask = queue.mask;
#endif
	u16* const vram = software.vram.data();
	for (u32 i = 0; i < count; ++i) {
		const auto& block = queue.data[i];
		const auto* pixels = Raw ? block.samples : block.pixels;
		u16* target = vram + block.target;
		constexpr u16 check = Check ? 0x8000u : 0u;
#if defined(__ARM_NEON) || defined(__SSE2__)
#if defined(__ARM_NEON)
		const auto src = vld1q_u16(pixels);
		auto keep = Textured ? vld1q_u16(block.samples) : blockMask(block.drawMask);
#else
		const auto src = _mm_load_si128(reinterpret_cast<const __m128i*>(pixels));
		auto keep = Textured ? _mm_load_si128(reinterpret_cast<const __m128i*>(block.samples)) : blockMask(block.drawMask);
#endif
		if constexpr (Textured) keep = textureMask(blockMask(block.drawMask), keep);
		writeBlock<Textured, Blend, Mode>(target, src, keep, check, mask, block.drawMask);
#else
		for (u32 lane = 0; lane < GX_GPU_BLOCK_PIXELS; ++lane) {
			if ((block.drawMask & (1u << lane)) || (Textured && block.samples[lane] == 0)) continue;
			const u16 pixel = pixels[lane];
			gxGpuSoftwareWriteRgb555(target[lane], pixel, Blend && (!Textured || (pixel & 0x8000u)), Mode, check, mask);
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
	constexpr bool direct = !textured && !blend;
	constexpr bool modulate = textured && (State & GX_BLOCK_MODULATE);
	constexpr bool shaded = (State & GX_BLOCK_SHADE) && (!textured || modulate);
	constexpr bool dither = (State & GX_BLOCK_DITHER) && (shaded || modulate);
	constexpr u32 mode = (State >> GX_BLOCK_TEXTURE_SHIFT) & 3u;
	constexpr u32 blendMode = blend ? (State >> GX_BLOCK_BLEND_SHIFT) & 3u : 0u;
	GxGpuBlockStages output{noStage, noStage, noStage};
	constexpr bool raw = textured && !modulate;
	if constexpr (textured && modulate) output.shade = shadeBlocks<shaded, dither, blend, !blend && check>;
	if constexpr (blend || raw) output.blend = blendBlocks<textured, raw, blend, blendMode, check>;
	if constexpr (Sprite) {
		if constexpr (mode == GX_GPU_TEXTURE_MODE_PALETTE8) output.texture = textureSpriteBlocks8;
		return output;
	} else if constexpr (!textured && !shaded && !blend) {
		return GxGpuTriangleHandler{setupOpaqueTriangle<check>, output};
	} else {
		constexpr bool swizzle = textured && mode < GX_GPU_TEXTURE_MODE_DIRECT16;
		if constexpr (textured) output.texture = swizzle ? textureIndexedBlocks<mode> : textureDirectBlocks;
#if defined(BMSX_PLATFORM_SNESMINI)
		if constexpr (textured && shaded) return GxGpuTriangleHandler{setupGouraudTextureBlocks<swizzle>, output};
#endif
		return GxGpuTriangleHandler{
			setupTriangleBlocks<textured, shaded, dither, swizzle, direct, direct && check>,
			output,
		};
	}
}

template<bool Sprite, size_t... I>
constexpr auto blockHandlers(std::index_sequence<I...>) {
	return std::array<decltype(blockHandler<0, Sprite>()), sizeof...(I)>{blockHandler<I, Sprite>()...};
}

} // namespace

const std::array<GxGpuTriangleHandler, GX_BLOCK_STATES> gxGpuTriangleHandlers =
	blockHandlers<false>(std::make_index_sequence<GX_BLOCK_STATES>{});
const std::array<GxGpuBlockStages, GX_INDEXED_SPRITE_STATES> gxGpuIndexedSpriteStages =
	blockHandlers<true>(std::make_index_sequence<GX_INDEXED_SPRITE_STATES>{});

} // namespace bmsx
