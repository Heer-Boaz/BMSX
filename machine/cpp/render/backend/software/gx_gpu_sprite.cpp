#include "render/backend/software/gx_gpu_sprite.h"

#include "machine/devices/gx/gpu_command_storage.h"
#include "render/backend/software/gx_gpu_block_lanes.h"
#include "render/backend/software/gx_gpu_state.h"
#include "render/backend/software/gx_gpu_vram.h"

#include <algorithm>
#include <array>
#include <cstring>

namespace bmsx {
namespace {

#if defined(__ARM_NEON) || defined(__SSE2__)
using namespace gx_gpu_block_detail;
#endif

// Coordinates after drawing-area clipping. For mirrored sprites U still
// advances toward the next block; flipX maps it back to the texture page.
struct GxGpuSprite {
	u32 x, y, width, rows, lineShift;
	u32 u, v, flipX;
	i32 dv;
	union {
		u32 modulation;
		u16 solid;
	};
	u16 check, mask;
};

struct SpriteRow {
	i32 x;
	u32 count, firstMask, lastMask;

	SpriteRow(const GxGpuSprite& sprite, u32 phase) {
		const u32 end = phase + sprite.width;
		x = static_cast<i32>(sprite.x) - static_cast<i32>(phase);
		count = (end + 7u) >> 3u;
		firstMask = (1u << phase) - 1u;
		lastMask = gxGpuBlockRightMask(end);
	}
};

// Blocks are aligned to the source, not the framebuffer. At the two VRAM
// edges move the covered lanes into a complete, in-row destination vector.
template<bool Palette8>
void shiftEdge(GxGpuRenderBlock* column, u32 rows, u32 stride, i32 shift) {
	const u32 left = shift > 0 ? shift : 0;
	const u32 right = shift < 0 ? -shift : 0;
	const u32 count = GX_GPU_BLOCK_PIXELS - left - right;
	const u32 mask = ~(((~column->drawMask & 0xffu) >> left) << right) & 0xffu;
	for (u32 row = 0; row < rows; ++row) {
		auto& block = column[row * stride];
		block.target += shift;
		block.drawMask = mask;
		if constexpr (Palette8) {
			std::memmove(block.colors[0] + right, block.colors[0] + left, count);
		} else {
			std::memmove(block.samples + right, block.samples + left, count * sizeof(u16));
		}
	}
}

#if defined(__ARM_NEON) || defined(__SSE2__)
// Keep consecutive texels in registers through the RGB555 write. As in
// DuckStation, the last vector covers the rest of the run with a width mask.
struct SpriteRun {
	u32 target, source, whole;
	i32 edge;
	u32 edgeSource;
	u32 keep = 0u;
	u32 turn = 0u;

	SpriteRun(u32 offset, u32 start, u32 width, u32 stride, bool flip)
		: target(offset), source(start), whole(width & ~(GX_GPU_BLOCK_PIXELS - 1u)) {
		const u32 tail = width - whole;
		if (!tail) return;
		// Slide the last vector back over its predecessor, preserving the
		// overlap. For a shorter run both windows must fit on their own row.
		u32 back = GX_GPU_BLOCK_PIXELS - tail;
		u32 sourceBack = back;
		if (!whole) {
			const u32 x = offset & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u);
			const u32 sx = flip ? stride - 1u - start : start;
			const u32 room = std::min(GX_GPU_VRAM_X_ADDRESS_PERIOD - x, stride - sx);
			const u32 shift = GX_GPU_BLOCK_PIXELS - std::min(room, GX_GPU_BLOCK_PIXELS);
			back = std::min(shift, x);
			sourceBack = std::min(shift, sx);
			turn = (sourceBack - back) & 7u;
		}
		edge = static_cast<i32>(whole) - static_cast<i32>(back);
		edgeSource = flip ? start + sourceBack - whole - 7u : start + whole - sourceBack;
		keep = 0xffu ^ (((1u << tail) - 1u) << back);
	}
};

// Only a sub-vector run against opposite physical edges can require
// different source and target alignment. Rotate its valid words in-lane.
PixelLanes alignSpriteEdge(PixelLanes pixels, u32 turn) {
#if defined(__ARM_NEON)
	if (turn & 1u) pixels = vextq_u16(pixels, pixels, 1);
	if (turn & 2u) pixels = vextq_u16(pixels, pixels, 2);
	if (turn & 4u) pixels = vextq_u16(pixels, pixels, 4);
#else
	if (turn & 1u) pixels = _mm_or_si128(_mm_srli_si128(pixels, 2), _mm_slli_si128(pixels, 14));
	if (turn & 2u) pixels = _mm_shuffle_epi32(pixels, 0x39);
	if (turn & 4u) pixels = _mm_shuffle_epi32(pixels, 0x4e);
#endif
	return pixels;
}

template<bool Textured, bool Modulate, bool Flip, bool Check, bool Blend, u32 Mode>
void drawSpriteVectors(GxGpuSoftwareState& software, const GxGpuSprite& sprite, const SpriteRun& run) {
	const auto& cache = software.textureCache;
	const u32 gain = Modulate ? sprite.modulation : 0u;
	const u16 tile = Textured ? 0u : sprite.solid;
	const u16 check = Check ? 0x8000u : 0u, mask = sprite.mask;
#if defined(__ARM_NEON)
	const auto zero = vdupq_n_u16(0);
	const auto solid = vdupq_n_u16(tile);
	const auto red = vdupq_n_u16(gain & 255u);
	const auto green = vdupq_n_u16((gain >> 8u) & 255u);
	const auto blue = vdupq_n_u16(gain >> 16u);
#else
	const auto zero = _mm_setzero_si128();
	const auto solid = _mm_set1_epi16(tile);
	const auto red = _mm_set1_epi16(gain & 255u);
	const auto green = _mm_set1_epi16((gain >> 8u) & 255u);
	const auto blue = _mm_set1_epi16(gain >> 16u);
#endif
	u16* const vram = software.vram.data();
	const u32 wordMask = software.vramWordMask;
	const u32 pitch = GX_GPU_VRAM_X_ADDRESS_PERIOD << sprite.lineShift;
	const auto* base = cache.direct;
	const u32 stride = cache.directStride, andY = cache.andY;
	const i32 dv = Textured ? sprite.dv : 0;
	const u32 start = run.source;
	const u32 whole = run.whole, keepBits = run.keep;
	u32 offset = run.target;
	u32 v = Textured ? sprite.v : 0u;
	for (u32 rows = sprite.rows; rows; --rows, offset += pitch) {
		u16* target = vram + (offset & wordMask);
		const u16* source;
		if constexpr (Textured) {
			source = base + (v & andY) * stride;
			v += dv;
		}
		const auto emit = [&]<bool Edge>(i32 block, u32 sx) {
			auto pixels = solid;
			auto keep = zero;
			if constexpr (Textured) {
#if defined(__ARM_NEON)
				pixels = vld1q_u16(source + sx);
				if constexpr (Flip) {
					pixels = vrev64q_u16(pixels);
					pixels = vextq_u16(pixels, pixels, 4);
				}
#else
				pixels = _mm_loadu_si128(reinterpret_cast<const __m128i*>(source + sx));
				if constexpr (Flip) {
					pixels = _mm_shufflelo_epi16(_mm_shufflehi_epi16(pixels, 0x1b), 0x1b);
					pixels = _mm_shuffle_epi32(pixels, 0x4e);
				}
#endif
				if constexpr (Edge) {
					if (run.turn) pixels = alignSpriteEdge(pixels, run.turn);
					keep = textureMask(keepBits, pixels);
				} else {
#if defined(__ARM_NEON)
					keep = vceqq_u16(pixels, zero);
#else
					keep = _mm_cmpeq_epi16(pixels, zero);
#endif
				}
				if constexpr (Modulate) pixels = modulateTexture<false>(pixels, red, green, blue, zero);
			} else if constexpr (Edge) {
				keep = blockMask(keepBits);
			}
			writeBlock<Textured, Blend, Mode>(target + block, pixels, keep, check, mask, Edge ? keepBits : 0u);
		};
		for (u32 x = 0; x < whole; x += GX_GPU_BLOCK_PIXELS) {
			emit.template operator()<false>(x, Flip ? start - x - 7u : start + x);
		}
		if (keepBits) emit.template operator()<true>(run.edge, run.edgeSource);
	}
}

// gpu_unai-style driver tables: select the inner loop once per primitive.
// E6's set mask is a per-draw vector OR, not a second set of drivers.
using SpriteDriver = void (*)(GxGpuSoftwareState&, const GxGpuSprite&, const SpriteRun&);
template<bool Textured, bool Modulate, bool Flip, bool Check>
constexpr std::array<SpriteDriver, 5> linearDrivers = {
	drawSpriteVectors<Textured, Modulate, Flip, Check, false, 0>,
	drawSpriteVectors<Textured, Modulate, Flip, Check, true, 0>,
	drawSpriteVectors<Textured, Modulate, Flip, Check, true, 1>,
	drawSpriteVectors<Textured, Modulate, Flip, Check, true, 2>,
	drawSpriteVectors<Textured, Modulate, Flip, Check, true, 3>,
};

template<bool Textured, bool Modulate, bool Flip>
constexpr std::array linearHandlers = {
	linearDrivers<Textured, Modulate, Flip, false>,
	linearDrivers<Textured, Modulate, Flip, true>,
};
constexpr std::array directDrivers = {
	std::array{linearHandlers<true, false, false>, linearHandlers<true, false, true>},
	std::array{linearHandlers<true, true, false>, linearHandlers<true, true, true>},
};
#endif

// Split the source once per texture-window or physical X seam, not
// once per row. The first fixed E2 bit limits each consecutive run.
void drawLinearSprite(GxGpuSoftwareState& software, const GxGpuSprite& sprite, bool textured, bool modulate, bool blend, u32 mode) {
	const auto& cache = software.textureCache;
	const bool flip = textured && sprite.flipX;
	const u16 check = sprite.check, mask = sprite.mask;
	const u32 pitch = GX_GPU_VRAM_X_ADDRESS_PERIOD << sprite.lineShift;
	const u32 targetBase = gxGpuSoftwareVramIndex(software, sprite.x, sprite.y);
	if (!textured && !blend && !check) {
		u32 offset = targetBase;
		for (u32 rows = sprite.rows; rows; --rows, offset += pitch) {
			u16* target = software.vram.data() + (offset & software.vramWordMask);
			std::fill_n(target, sprite.width, static_cast<u16>(sprite.solid | mask));
		}
		return;
	}
#if defined(__ARM_NEON) || defined(__SSE2__)
	const auto& drivers = textured ? directDrivers[modulate][flip] : linearHandlers<false, false, false>;
	const auto vectorDriver = drivers[check != 0u][blend ? 1u + mode : 0u];
#endif
	const u32 stride = textured ? cache.directStride : GX_GPU_VRAM_X_ADDRESS_PERIOD;
	const u32 period = (cache.andX + 1u) & ~cache.andX;
	for (u32 left = 0; left < sprite.width;) {
		u32 count = sprite.width - left;
		u32 start = 0;
		if (textured) {
			const u32 u = sprite.u + left;
			start = (cache.directX + ((u ^ sprite.flipX) & cache.andX)) & (stride - 1u);
			count = std::min(count, period - (u & (period - 1u)));
			count = std::min(count, flip ? start + 1u : stride - start);
		}
#if defined(__ARM_NEON) || defined(__SSE2__)
		vectorDriver(software, sprite, SpriteRun(targetBase + left, start, count, stride, flip));
#else
		const i32 step = flip ? -1 : 1;
		u32 offset = targetBase + left;
		u32 v = textured ? sprite.v : 0u;
		for (u32 rows = sprite.rows; rows; --rows, offset += pitch) {
			u16* target = software.vram.data() + (offset & software.vramWordMask);
			if (!textured) {
				for (u32 x = 0; x < count; ++x) gxGpuSoftwareWriteRgb555(target[x], sprite.solid, blend, mode, check, mask);
				continue;
			}
			const u16* source = cache.direct + (v & cache.andY) * stride + start;
			v += sprite.dv;
			for (u32 x = 0; x < count; ++x) {
				const u16 texel = source[static_cast<i32>(x) * step];
				if (!texel) continue;
				const u16 pixel = modulate ? gxGpuSoftwareModulateTexture(texel, sprite.modulation, 0u) : texel;
				gxGpuSoftwareWriteRgb555(target[x], pixel, blend && (texel & 0x8000u), mode, check, mask);
			}
		}
#endif
		left += count;
	}
}

// Walk the swizzled page by tile columns. Each sub-tile reserves up to
// 16 pairs of blocks together; only an exposed half needs a single block.
template<bool FourBit>
void setupIndexedSprite(GxGpuSoftwareState& software, const GxGpuSprite& sprite) {
	const SpriteRow span(sprite, sprite.u & 7u);
	const auto& cache = software.textureCache;
#if defined(__ARM_NEON)
	uint8x8x2_t low, high;
	if constexpr (FourBit) {
		const auto words = vld2q_u8(reinterpret_cast<const u8*>(cache.clut));
		low = {{vget_low_u8(words.val[0]), vget_high_u8(words.val[0])}};
		high = {{vget_low_u8(words.val[1]), vget_high_u8(words.val[1])}};
	}
#endif
	auto setup = [&]<bool Flip>() {
		auto fetch = [&](GxGpuRenderBlock& block, const u8* source) {
#if defined(__ARM_NEON)
			auto indices = vld1_u8(source);
			if constexpr (Flip) indices = vrev64_u8(indices);
			if constexpr (FourBit) {
				// Interleave the CLUT bytes in registers. A VST2 pair made
				// from independent table results spills on ARMv7 GCC.
				const auto pixels = vzip_u8(vtbl2_u8(low, indices), vtbl2_u8(high, indices));
				vst1q_u8(reinterpret_cast<u8*>(block.samples), vcombine_u8(pixels.val[0], pixels.val[1]));
			} else {
				vst1_u8(block.colors[0], indices);
			}
#else
			if constexpr (FourBit) {
				for (u32 i = 0; i < GX_GPU_BLOCK_PIXELS; ++i) block.samples[i] = cache.clut[source[Flip ? 7u - i : i]];
			} else if constexpr (Flip) std::reverse_copy(source, source + GX_GPU_BLOCK_PIXELS, block.colors[0]);
			else std::copy_n(source, GX_GPU_BLOCK_PIXELS, block.colors[0]);
#endif
		};
		auto column = [&]<u32 Width>(u32 first) {
			const u32 u = (sprite.u & ~7u) + first * GX_GPU_BLOCK_PIXELS;
			const i32 x = span.x + static_cast<i32>(first * GX_GPU_BLOCK_PIXELS);
			const i32 right = static_cast<i32>(GX_GPU_VRAM_X_ADDRESS_PERIOD) - x - static_cast<i32>(Width * GX_GPU_BLOCK_PIXELS);
			const u32 firstMask = first == 0 ? span.firstMask : 0u;
			const u32 lastMask = first + Width == span.count ? span.lastMask : 0u;
			const u32 sourceX = ((u ^ sprite.flipX) & cache.andX) & ~7u;
			const u32 secondX = sourceX ^ (cache.andX & 8u);
			const auto* a = cache.indices + gxGpuSoftwareTextureOffset(sourceX, 0u);
			const auto* b = cache.indices + gxGpuSoftwareTextureOffset(secondX, 0u);
			u32 v = sprite.v;
			u32 y = sprite.y;
			u32 rows = sprite.rows;
			while (rows) {
				const u32 toEdge = sprite.dv < 0 ? v & 15u : ~v & 15u;
				const u32 run = std::min(rows, (toEdge >> sprite.lineShift) + 1u);
				auto* blocks = software.blocks.reserve(software, run * Width);
				const u32 tileY = (v & cache.andY & 0xf0u) << 8u;
				for (u32 r = 0; r < run; ++r, y += 1u << sprite.lineShift, v += sprite.dv) {
					const u32 target = (y * GX_GPU_VRAM_X_ADDRESS_PERIOD & software.vramWordMask) + x;
					const u32 offset = tileY + ((v & cache.andY & 15u) << 4u);
					auto* block = blocks + r * Width;
					block->target = target;
					block->drawMask = Width == 1 ? firstMask | lastMask : firstMask;
					fetch(*block, a + offset);
					if constexpr (Width == 2) {
						block[1].target = target + GX_GPU_BLOCK_PIXELS;
						block[1].drawMask = lastMask;
						fetch(block[1], b + offset);
					}
				}
				if (x < 0) shiftEdge<!FourBit>(blocks, run, Width, -x);
				if (right < 0) shiftEdge<!FourBit>(blocks + Width - 1u, run, Width, right);
				rows -= run;
			}
		};
		u32 i = 0;
		if (sprite.u & 8u) column.template operator()<1>(i++);
		for (; i + 1u < span.count; i += 2u) column.template operator()<2>(i);
		if (i < span.count) column.template operator()<1>(i);
	};
	if (sprite.flipX) setup.template operator()<true>();
	else setup.template operator()<false>();
}

constexpr std::array indexedDrivers = {setupIndexedSprite<true>, setupIndexedSprite<false>};

} // namespace

void drawGxGpuSoftwareSprite(GxGpuSoftwareState& software, const GxGpuCommandStorage& commands, size_t index) {
	const u32 start = commands.commandWordStart[index];
	const u32 opcode = commands.commandOpcode[index];
	const u32 xy = commands.words[start + 1u];
	const u32 size = commands.commandRectangleSize[index];
	const u32 offset = commands.commandDrawingOffsetWord[index];
	const i32 x = gxGpuRectangleX(xy, offset);
	const i32 y = gxGpuRectangleY(xy, offset);
	const u32 ext = commands.commandVramYAddressExtensionWord[index];
	const u32 tl = commands.commandDrawingAreaTopLeftWord[index];
	const u32 br = commands.commandDrawingAreaBottomRightWord[index];
	const i32 left = std::max<i32>(gxGpuDrawingAreaLeft(tl, br), x);
	const i32 right = std::min<i32>(gxGpuDrawingAreaRightExclusive(tl, br), x + (size & 0xffffu));
	const i32 bottom = std::min<i32>(gxGpuDrawingAreaBottomExclusive(tl, br, ext), y + (size >> 16u));
	i32 top = std::max<i32>(gxGpuDrawingAreaTop(tl, br, ext), y);
	const i32 skipped = commands.commandSkippedLineParity[index];
	if ((top & 1) == skipped) ++top;
	if (left >= right || top >= bottom) return;

	const u32 lineShift = skipped == GX_GPU_SKIPPED_LINE_NONE ? 0u : 1u;
	const u32 mode = commands.commandDrawModeWord[index];
	const u32 mask = commands.commandMaskBitModeWord[index];
	const u32 color = commands.words[start] & 0xffffffu;
	const bool textured = gxGpuCommandTextureEnabled(opcode);
	const bool blend = gxGpuCommandSemiTransparencyEnabled(opcode);
	const u32 blendMode = gxGpuDrawModeTransparencyMode(mode);
	const u32 width = right - left;
	const u32 rows = ((bottom - top - 1) >> lineShift) + 1;
	const bool dot = width == 1u && rows == 1u;
	const u32 format = gxGpuDrawModeTextureMode(mode);
	const bool indexed = textured && format < GX_GPU_TEXTURE_MODE_DIRECT16;
	auto& blocks = software.blocks;
	if (blocks.count && (dot || !indexed)) blocks.flush(software);

	GxGpuSprite sprite;
	auto& cache = software.textureCache;
	bool modulate = false;
	if (textured) {
		modulate = !gxGpuCommandRawTextureEnabled(opcode) && color != 0x808080u;
		const u32 texture = commands.words[start + 2u];
		const i32 du = gxGpuDrawModeTextureRectangleXFlip(mode) ? -1 : 1;
		const i32 dv = gxGpuDrawModeTextureRectangleYFlip(mode) ? -1 : 1;
		const u32 u = gxGpuTextureU(texture) + (left - x) * du;
		const u32 v = gxGpuTextureV(texture) + (top - y) * dv;
		const u32 window = commands.commandTextureWindowWord[index];
		if (dot) {
			const u16 texel = gxGpuSoftwareReadTexel(software, mode, texture, window, ext, u, v);
			if (!texel) return;
			sprite.solid = modulate ? gxGpuSoftwareModulateTexture(texel, color, 0u) : texel;
		} else {
			if (indexed) {
				const u32 state = gxGpuBlockState(opcode, mode, mask, false, color);
				blocks.select(software, gxGpuIndexedSpriteStages[state], modulate ? color : 0u, mask);
			}
			cache.select(software, mode, texture, window, ext);
			cache.latch(software, left, top, right, bottom, ext,
				u * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, v * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
				du * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, 0u, 0u, dv * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE);
			sprite.flipX = du < 0 ? 255u : 0u;
			sprite.u = u ^ sprite.flipX;
			sprite.v = v;
			sprite.dv = dv * (1 << lineShift);
		}
	} else sprite.solid = gxGpuSoftwareRgb888WordToRgb555(color);
	const u16 check = gxGpuMaskBitCheckBeforeDraw(mask) ? 0x8000u : 0u;
	const u16 set = gxGpuMaskBitSetWhileDrawing(mask) ? 0x8000u : 0u;
	// MAME's Dot/TexturedDot path also applies when clipping or field
	// selection leaves exactly one pixel of a variable-size rectangle.
	if (dot) {
		const u32 target = gxGpuSoftwareVramIndex(software, left, top);
		const u16 pixel = sprite.solid;
		const bool translucent = blend && (!textured || (pixel & 0x8000u));
		if (gxGpuSoftwareWriteRgb555(software.vram[target], pixel, translucent, blendMode, check, set)) cache.invalidateWord(target);
		return;
	}
	sprite.x = left;
	sprite.y = top;
	sprite.width = width;
	sprite.rows = rows;
	sprite.lineShift = lineShift;
	if (indexed) {
		indexedDrivers[format](software, sprite);
		return;
	}
	sprite.check = check;
	sprite.mask = set;
	if (textured) sprite.modulation = color;
	else cache.invalidate(left, top, right, bottom, ext);
	drawLinearSprite(software, sprite, textured, modulate, blend, blendMode);
}

} // namespace bmsx
