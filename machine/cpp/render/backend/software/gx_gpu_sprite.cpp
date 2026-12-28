#include "render/backend/software/gx_gpu_sprite.h"

#include "machine/devices/gx/gpu_command_storage.h"
#include "render/backend/software/gx_gpu_block_lanes.h"
#include "render/backend/software/gx_gpu_state.h"
#include "render/backend/software/gx_gpu_vram.h"

#include <algorithm>
#include <cstring>

namespace bmsx {

// Coordinates after drawing-area clipping. For mirrored sprites U still
// advances toward the next block; flipX maps it back to the texture page.
struct GxGpuSprite {
	u32 x, y, width, rows, lineShift;
	u32 u, v, flipX;
	i32 dv;
	u16 color;
};

namespace gx_gpu_block_detail {
namespace {

struct SpriteRow {
	i32 x;
	u32 count, firstMask, lastMask;

	SpriteRow(const GxGpuSprite& sprite, u32 phase) {
		const u32 end = phase + sprite.width;
		x = static_cast<i32>(sprite.x) - static_cast<i32>(phase);
		count = (end + 7u) >> 3u;
		firstMask = (1u << phase) - 1u;
		lastMask = (0xffu << (((end - 1u) & 7u) + 1u)) & 0xffu;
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

} // namespace

void fillSprite(GxGpuSoftwareState& software, const GxGpuSprite& sprite) {
	const u16 pixel = sprite.color | software.blocks.mask;
	u32 y = sprite.y;
	for (u32 row = 0; row < sprite.rows; ++row, y += 1u << sprite.lineShift) {
		std::fill_n(software.vram.data() + gxGpuSoftwareVramIndex(software, sprite.x, y), sprite.width, pixel);
	}
}

void setupSolidSprite(GxGpuSoftwareState& software, const GxGpuSprite& sprite) {
	// With no texture phase a solid run starts at X, unless the last
	// vector would cross the row. An eight-pixel run then needs only one block.
	const u32 right = sprite.x + ((sprite.width + 7u) & ~7u);
	const SpriteRow span(sprite, right > GX_GPU_VRAM_X_ADDRESS_PERIOD ? right - GX_GPU_VRAM_X_ADDRESS_PERIOD : 0u);
	const u16 color = sprite.color;
	const u32 firstMask = span.count == 1 ? span.firstMask | span.lastMask : span.firstMask;
#if defined(__ARM_NEON) || defined(__SSE2__)
	const auto first = blockMask(firstMask);
	const auto last = blockMask(span.lastMask);
#if defined(__ARM_NEON)
	const auto pixels = vdupq_n_u16(color);
	const auto zero = vdupq_n_u16(0);
#else
	const auto pixels = _mm_set1_epi16(color);
	const auto zero = _mm_setzero_si128();
#endif
	const auto emit = [&](GxGpuRenderBlock& block, u32 target, PixelLanes keep) {
		block.target = target;
#if defined(__ARM_NEON)
		vst1q_u16(block.pixels, pixels);
		vst1q_u16(block.samples, keep);
#else
		_mm_store_si128(reinterpret_cast<__m128i*>(block.pixels), pixels);
		_mm_store_si128(reinterpret_cast<__m128i*>(block.samples), keep);
#endif
	};
#else
	const u32 first = firstMask, last = span.lastMask, zero = 0;
	const auto emit = [&](GxGpuRenderBlock& block, u32 target, u32 keep) {
		block.target = target;
		for (u32 lane = 0; lane < GX_GPU_BLOCK_PIXELS; ++lane) {
			block.pixels[lane] = color;
			block.samples[lane] = (keep & (1u << lane)) ? 0xffffu : 0u;
		}
	};
#endif
	u32 y = sprite.y;
	for (u32 row = 0; row < sprite.rows; ++row, y += 1u << sprite.lineShift) {
		auto* blocks = software.blocks.reserve(software, span.count);
		const u32 target = gxGpuSoftwareVramIndex(software, span.x, y);
		emit(blocks[0], target, first);
		if (span.count == 1) continue;
		const u32 end = span.count - 1u;
		for (u32 i = 1; i < end; ++i) emit(blocks[i], target + i * GX_GPU_BLOCK_PIXELS, zero);
		emit(blocks[end], target + end * GX_GPU_BLOCK_PIXELS, last);
	}
}

// 16-bit sprites take whole, aligned eight-word reads. E2 can only fix
// bits 3..7 of U, even when the window has holes or U runs backwards.
void setupDirectSprite(GxGpuSoftwareState& software, const GxGpuSprite& sprite) {
	const SpriteRow span(sprite, sprite.u & 7u);
	const auto& cache = software.textureCache;
	const u32 maskX = cache.andX;
	const u32 maskY = cache.andY;
	const u32 pageX = cache.directX;
	const u32 stride = cache.directStride;
	const u16* page = cache.direct;
	auto setup = [&]<bool Flip>() {
		const auto emit = [&](GxGpuRenderBlock& block, const u16* pixels, u32 u, u32 target, u32 mask) {
			const auto* texels = pixels + ((pageX + (u & maskX)) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u));
			block.target = target;
			block.drawMask = mask;
#if defined(__ARM_NEON)
			auto sample = vld1q_u16(texels);
			if constexpr (Flip) {
				sample = vrev64q_u16(sample);
				sample = vextq_u16(sample, sample, 4);
			}
			vst1q_u16(block.samples, sample);
#elif defined(__SSE2__)
			auto sample = _mm_loadu_si128(reinterpret_cast<const __m128i*>(texels));
			if constexpr (Flip) {
				sample = _mm_shufflelo_epi16(_mm_shufflehi_epi16(sample, 0x1b), 0x1b);
				sample = _mm_shuffle_epi32(sample, 0x4e);
			}
			_mm_store_si128(reinterpret_cast<__m128i*>(block.samples), sample);
#else
			if constexpr (Flip) std::reverse_copy(texels, texels + GX_GPU_BLOCK_PIXELS, block.samples);
			else std::copy_n(texels, GX_GPU_BLOCK_PIXELS, block.samples);
#endif
		};
		if (span.count == 1) {
			const u32 u = (sprite.u & ~7u) ^ (Flip ? 0xf8u : 0u);
			const u32 mask = span.firstMask | span.lastMask;
			const i32 right = static_cast<i32>(GX_GPU_VRAM_X_ADDRESS_PERIOD - GX_GPU_BLOCK_PIXELS) - span.x;
			const i32 shift = span.x < 0 ? -span.x : std::min(right, 0);
			u32 v = sprite.v;
			u32 y = sprite.y;
			u32 rows = sprite.rows;
			while (rows) {
				const u32 run = std::min(rows, GX_GPU_BLOCK_BATCH);
				auto* blocks = software.blocks.reserve(software, run);
				for (u32 i = 0; i < run; ++i, y += 1u << sprite.lineShift, v += sprite.dv) {
					const u32 target = (y * GX_GPU_VRAM_X_ADDRESS_PERIOD & software.vramWordMask) + span.x;
					emit(blocks[i], page + (v & maskY) * stride, u, target, mask);
				}
				if (shift) shiftEdge<false>(blocks, run, 1, shift);
				rows -= run;
			}
			return;
		}
		// A full VRAM row with two partial ends can need 129 blocks.
		for (u32 first = 0; first < span.count; first += GX_GPU_BLOCK_BATCH) {
			const u32 count = std::min(GX_GPU_BLOCK_BATCH, span.count - first);
			const i32 x = span.x + static_cast<i32>(first * GX_GPU_BLOCK_PIXELS);
			const i32 right = static_cast<i32>(GX_GPU_VRAM_X_ADDRESS_PERIOD) - x - static_cast<i32>(count * GX_GPU_BLOCK_PIXELS);
			const u32 lastMask = first + count == span.count ? span.lastMask : 0u;
			const u32 firstMask = (first == 0 ? span.firstMask : 0u) | (count == 1 ? lastMask : 0u);
			const u32 u0 = ((sprite.u & ~7u) + first * GX_GPU_BLOCK_PIXELS) ^ (Flip ? 0xf8u : 0u);
			const u32 end = count - 1u;
			constexpr u32 du = Flip ? -GX_GPU_BLOCK_PIXELS : GX_GPU_BLOCK_PIXELS;
			u32 v = sprite.v;
			u32 y = sprite.y;
			for (u32 row = 0; row < sprite.rows; ++row, y += 1u << sprite.lineShift, v += sprite.dv) {
				auto* blocks = software.blocks.reserve(software, count);
				const auto* pixels = page + (v & maskY) * stride;
				const u32 target = (y * GX_GPU_VRAM_X_ADDRESS_PERIOD & software.vramWordMask) + x;
				emit(blocks[0], pixels, u0, target, firstMask);
				if (end) {
					for (u32 i = 1; i < end; ++i) emit(blocks[i], pixels, u0 + i * du, target + i * GX_GPU_BLOCK_PIXELS, 0u);
					emit(blocks[end], pixels, u0 + end * du, target + end * GX_GPU_BLOCK_PIXELS, lastMask);
				}
				if (x < 0) shiftEdge<false>(blocks, 1, 1, -x);
				if (right < 0) shiftEdge<false>(blocks + count - 1u, 1, 1, right);
			}
		}
	};
	if (sprite.flipX) setup.template operator()<true>();
	else setup.template operator()<false>();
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
				const uint8x8x2_t pixels = {{vtbl2_u8(low, indices), vtbl2_u8(high, indices)}};
				vst2_u8(reinterpret_cast<u8*>(block.samples), pixels);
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

template void setupIndexedSprite<true>(GxGpuSoftwareState&, const GxGpuSprite&);
template void setupIndexedSprite<false>(GxGpuSoftwareState&, const GxGpuSprite&);

} // namespace gx_gpu_block_detail

void drawGxGpuSoftwareSprite(GxGpuSoftwareState& software, const GxGpuCommandStorage& commands, size_t index) {
	const u32 start = commands.commandWordStart[index];
	const u32 opcode = commands.commandOpcode[index];
	const u32 xy = commands.words[start + 1u];
	const u32 size = commands.words[start + commands.drawSizeOffset[commands.commandDrawIndex[index]]];
	const u32 offset = commands.commandDrawingOffsetWord[index];
	const i32 x = gxGpuSigned11(gxGpuSigned11(offset) + gxGpuSigned11(xy));
	const i32 y = gxGpuSigned11(gxGpuDrawingOffsetY(offset) + gxGpuVertexY(xy));
	const u32 ext = commands.commandVramYAddressExtensionWord[index];
	const u32 tl = commands.commandDrawingAreaTopLeftWord[index];
	const u32 br = commands.commandDrawingAreaBottomRightWord[index];
	const i32 left = std::max<i32>(gxGpuDrawingAreaLeft(tl, br), x);
	const i32 right = std::min<i32>(gxGpuDrawingAreaRightExclusive(tl, br), x + gxGpuCommandRectangleWidth(opcode, size));
	const i32 bottom = std::min<i32>(gxGpuDrawingAreaBottomExclusive(tl, br, ext), y + gxGpuCommandRectangleHeight(opcode, size));
	i32 top = std::max<i32>(gxGpuDrawingAreaTop(tl, br, ext), y);
	const i32 skipped = commands.commandSkippedLineParity[index];
	if ((top & 1) == skipped) ++top;
	if (left >= right || top >= bottom) return;

	const u32 lineShift = skipped == GX_GPU_SKIPPED_LINE_NONE ? 0u : 1u;
	const u32 mode = commands.commandDrawModeWord[index];
	const u32 mask = commands.commandMaskBitModeWord[index];
	const u32 color = commands.words[start] & 0xffffffu;
	u32 state = gxGpuBlockState(opcode, mode, mask, false);
	if (color == 0x808080u) state &= ~GX_BLOCK_MODULATE;
	const auto& handler = gxGpuSpriteHandlers[state];
	software.blocks.select(software, handler.output, state & GX_BLOCK_MODULATE ? color : 0u, mask);
	GxGpuSprite sprite;
	sprite.x = left;
	sprite.y = top;
	sprite.width = right - left;
	sprite.rows = ((bottom - top - 1) >> lineShift) + 1;
	sprite.lineShift = lineShift;
	auto& cache = software.textureCache;
	if (state & GX_BLOCK_TEXTURE) {
		const u32 texture = commands.words[start + 2u];
		const i32 du = gxGpuDrawModeTextureRectangleXFlip(mode) ? -1 : 1;
		const i32 dv = gxGpuDrawModeTextureRectangleYFlip(mode) ? -1 : 1;
		const u32 u = gxGpuTextureU(texture) + (left - x) * du;
		const u32 v = gxGpuTextureV(texture) + (top - y) * dv;
		cache.select(software, mode, texture, commands.commandTextureWindowWord[index], ext);
		cache.latch(software, left, top, right, bottom, ext,
			u * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, v * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
			du * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, 0u, 0u, dv * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE);
		sprite.flipX = du < 0 ? 255u : 0u;
		sprite.u = u ^ sprite.flipX;
		sprite.v = v;
		sprite.dv = dv * (1 << lineShift);
	} else {
		cache.invalidate(left, top, right, bottom, ext);
		sprite.color = gxGpuSoftwareRgb888WordToRgb555(color);
	}
	handler.setup(software, sprite);
}

} // namespace bmsx
