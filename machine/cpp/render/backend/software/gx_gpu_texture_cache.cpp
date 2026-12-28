#include "render/backend/software/gx_gpu_texture_cache.h"
#include "render/backend/gx_gpu_render_rules.h"
#include "render/backend/software/gx_gpu_state.h"

#include <algorithm>
#include <cstring>
#if defined(__ARM_NEON)
#include <arm_neon.h>
#elif defined(__SSE2__)
#include <emmintrin.h>
#endif

namespace bmsx {
namespace {

constexpr u32 pageBytes = 256u * 256u;
constexpr u32 tileBytes = 16u * 16u;

// E2 preserves at least the low three bits. Each replaced bit folds two
// cells together: at most 16 distinct cells, one split by the UV seam.
struct TextureAxis {
	struct Run { u32 first, size; };
	std::array<Run, 17> runs;
	u32 count;

	void project(u32 base, u32 stepX, u32 stepY, i32 width, i32 height, u32 andBits, u32 orBits) {
		// Take the affine extrema before wrapping the 20-bit accumulator.
		// These cover diagonal gradients as well as a sprite's +/-1 steps.
		const i32 start = static_cast<i32>(base & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK);
		const i32 dx = gxGpuTriangleAttributeSignedStep(stepX & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK) * (width - 1);
		const i32 dy = gxGpuTriangleAttributeSignedStep(stepY & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK) * (height - 1);
		const i32 low = (start + std::min(0, dx) + std::min(0, dy)) >> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
		const i32 high = (start + std::max(0, dx) + std::max(0, dy)) >> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
		const i32 mask = andBits & ~(andBits + 1u);
		const u32 first = (low & andBits) | orBits;
		if (high <= (low | mask)) {
			runs[0] = {first, static_cast<u32>(high - low + 1)};
			count = 1u;
			return;
		}

		// Project whole cells once. Keep the two exposed fragments exact,
		// unless a whole cell or their union already covers both.
		const u32 shift = std::countr_one(andBits);
		const i32 begin = (low | mask) + 1, end = high & ~mask;
		u32 cells = begin < end ? gxGpuTextureAxisCells(begin, end - 1, shift, andBits, orBits) : 0u;
		const u32 last = (high & andBits) | orBits;
		const u32 firstBit = 1u << (first >> shift), lastBit = 1u << (last >> shift);
		if (firstBit == lastBit && first <= last + 1u) cells |= firstBit;
		count = 0u;
		if (!(cells & firstBit)) runs[count++] = {first, static_cast<u32>(begin - low)};
		if (!(cells & lastBit)) runs[count++] = {last & ~mask, static_cast<u32>(high - end + 1)};
		for (; cells; cells &= cells - 1u) {
			runs[count++] = {static_cast<u32>(std::countr_zero(cells)) << shift, 1u << shift};
		}
	}

	bool overlaps(u32 origin, u32 start, u32 size, u32 addressMask) const {
		for (u32 i = 0; i < count; ++i) {
			if (gxGpuVramRunsOverlap(origin + runs[i].first, runs[i].size, start, size, addressMask)) return true;
		}
		return false;
	}
};

// An X wrap stays in the same 256-row band, even for an 8-bit page at X=960.
u32 columns(u32 left, u32 right) {
	const u32 first = left >> 6u;
	const u32 count = ((right + 63u) >> 6u) - first;
	const u32 bits = ((1u << count) - 1u) << first;
	return (bits | (bits >> 16u)) & 0xffffu;
}

void decodeTile4(const u16* source, u8* target) {
	for (u32 line = 0; line < 16u; ++line) {
		const u16* words = source + line * GX_GPU_VRAM_X_ADDRESS_PERIOD;
		u8* dst = target + line * 16u;
#if defined(__ARM_NEON)
		const uint8x8_t bytes = vreinterpret_u8_u16(vld1_u16(words));
		const uint8x8x2_t nibbles = {vand_u8(bytes, vdup_n_u8(15u)), vshr_n_u8(bytes, 4)};
		vst2_u8(dst, nibbles);
#elif defined(__SSE2__)
		const __m128i bytes = _mm_loadl_epi64(reinterpret_cast<const __m128i*>(words));
		const __m128i nibbles = _mm_unpacklo_epi8(bytes, _mm_srli_epi16(bytes, 4));
		_mm_storeu_si128(reinterpret_cast<__m128i*>(dst), _mm_and_si128(nibbles, _mm_set1_epi8(15)));
#else
		for (u32 i = 0; i < 4u; ++i) {
			const u16 word = words[i];
			dst[4u * i] = word & 15u;
			dst[4u * i + 1u] = (word >> 4u) & 15u;
			dst[4u * i + 2u] = (word >> 8u) & 15u;
			dst[4u * i + 3u] = word >> 12u;
		}
#endif
	}
}

template<bool FourBit>
void decodeSlice(const u16* source, u8* target) {
	constexpr u32 tiles = FourBit ? 16u : 8u;
	for (u32 y = 0; y < 16u; ++y) {
		for (u32 x = 0; x < tiles; ++x) {
			const auto* words = source + y * 16u * GX_GPU_VRAM_X_ADDRESS_PERIOD + x * (64u / tiles);
			auto* tile = target + (y * 16u + x) * tileBytes;
			if constexpr (FourBit) {
				decodeTile4(words, tile);
			} else {
				for (u32 line = 0; line < 16u; ++line) {
#if defined(__ARM_NEON)
					vst1q_u8(tile + line * 16u, vreinterpretq_u8_u16(vld1q_u16(words + line * GX_GPU_VRAM_X_ADDRESS_PERIOD)));
#else
					std::memcpy(tile + line * 16u, words + line * GX_GPU_VRAM_X_ADDRESS_PERIOD, 16u);
#endif
				}
			}
		}
	}
}

} // namespace

// Two VRAM sizes for 4-bit indices, one for each parity of 8-bit pages.
// Do not touch the banks until a dirty page is first sampled.
GxGpuSoftwareTextureCache::GxGpuSoftwareTextureCache(size_t vramByteCount)
	: pages(new u8[vramByteCount * 4u]),
	  bankSize(static_cast<u32>(vramByteCount)),
	  rowMask(static_cast<u32>(vramByteCount / GX_GPU_VRAM_ADDRESS_ROW_BYTE_COUNT) - 1u),
	  directLatch(new u16[256u * 256u]{}) {
	clear();
}

void GxGpuSoftwareTextureCache::clear() {
	active = false;
	dirty4.fill(0xffffu);
	for (auto& parity : dirty8) parity.fill(0xffffu);
}

bool GxGpuSoftwareTextureCache::dirtySources(u32 band, u32 mask) {
	dirty8[0][band] |= mask;
	dirty8[1][band] |= mask;
	if (band == (clutIndex >> 18u) && (mask & clutMask)) {
		active = false;
		return clut != clutLatch.data();
	}
	if (band == (page >> 4u) && (mask & pageMask)) {
		active = false;
		return mode >= GX_GPU_TEXTURE_MODE_DIRECT16;
	}
	return false;
}

void GxGpuSoftwareTextureCache::invalidateWord(u32 index) {
	const u32 band = index >> 18u;
	const u32 bit = 1u << ((index >> 6u) & 15u);
	dirty4[band] |= bit;
	dirtySources(band, bit);
}

bool GxGpuSoftwareTextureCache::invalidate(u32 left, u32 top, u32 right, u32 bottom, u32 vramYAddressExtensionWord) {
	const u32 mask = columns(left, right);
	const u32 bandMask = (gxGpuVramYAddressMask(vramYAddressExtensionWord) & rowMask) >> 8u;
	bool overlap = false;
	for (u32 y = top & ~255u; y < bottom; y += 256u) {
		const u32 band = (y >> 8u) & bandMask;
		dirty4[band] |= mask;
		overlap |= dirtySources(band, mask);
	}
	return overlap;
}

void GxGpuSoftwareTextureCache::update(const u16* vram, u32 x, u32 y, u32 width, u32 height, u32 vramYAddressExtensionWord) {
	// A small aligned transfer into a resident 4-bit page needs only one tile.
	if ((x & 3u) == 0u && (y & 15u) == 0u && width <= 4u && height <= 16u) {
		y &= rowMask;
		const u32 band = y >> 8u;
		const u32 column = x >> 6u;
		const u32 bit = 1u << column;
		dirtySources(band, bit);
		if ((dirty4[band] & bit) == 0u) {
			u8* dst = pages.get() + (band * 16u + column) * pageBytes + gxGpuSoftwareTextureOffset(x * 4u, y);
			decodeTile4(vram + y * GX_GPU_VRAM_X_ADDRESS_PERIOD + x, dst);
		}
	} else {
		invalidate(x, y, x + width, y + height, vramYAddressExtensionWord);
	}
}

void GxGpuSoftwareTextureCache::select(GxGpuSoftwareState& software, u32 drawModeWord, u32 textureWord,
	u32 textureWindowWord, u32 vramYAddressExtensionWord) {
	const u32 nextMode = gxGpuDrawModeTextureMode(drawModeWord);
	const u32 x = gxGpuDrawModeTexturePageBaseX(drawModeWord);
	const u32 y = gxGpuDrawModeTexturePageBaseY(drawModeWord, vramYAddressExtensionWord) & rowMask;
	const u32 band = y >> 8u;
	const u32 column = x >> 6u;
	const u32 nextPage = band * 16u + column;
	const u32 clutX = gxGpuTextureClutBaseX(textureWord);
	const u32 clutY = gxGpuTextureClutBaseY(textureWord, vramYAddressExtensionWord) & rowMask;
	const u32 nextClut = nextMode >= GX_GPU_TEXTURE_MODE_DIRECT16 ? 0u : clutY * GX_GPU_VRAM_X_ADDRESS_PERIOD + clutX;
	if (active && mode == nextMode && page == nextPage && clutIndex == nextClut && window == textureWindowWord) return;

	// Binding barrier: writes to either source also end the previous binding.
	software.blocks.flush(software);
	active = true;
	mode = nextMode;
	page = nextPage;
	pageMask = columns(x, x + (256u >> gxGpuTextureWordShift(mode)));
	clutIndex = nextClut;
	window = textureWindowWord;
	andX = gxGpuTextureWindowAndX(window);
	andY = gxGpuTextureWindowAndY(window);
	const u32 orX = gxGpuTextureWindowOrX(window);
	const u32 orY = gxGpuTextureWindowOrY(window);
	const u16* vram = software.vram.data();
	const u16* row = vram + y * GX_GPU_VRAM_X_ADDRESS_PERIOD;
	if (mode >= GX_GPU_TEXTURE_MODE_DIRECT16) {
		clutMask = 0u;
		direct = row + orY * GX_GPU_VRAM_X_ADDRESS_PERIOD;
		directStride = GX_GPU_VRAM_X_ADDRESS_PERIOD;
		directX = x + orX;
		return;
	}

	const u32 count = mode == GX_GPU_TEXTURE_MODE_PALETTE4 ? 16u : 256u;
	clutMask = columns(clutX, clutX + count);
	clut = vram + clutIndex;
	if (clutX + count > GX_GPU_VRAM_X_ADDRESS_PERIOD) {
		const u32 first = GX_GPU_VRAM_X_ADDRESS_PERIOD - clutX;
		std::copy_n(clut, first, clutLatch.data());
		std::copy_n(clut - clutX, count - first, clutLatch.data() + first);
		clut = clutLatch.data();
	}

	u8* base;
	if (mode == GX_GPU_TEXTURE_MODE_PALETTE4) {
		base = pages.get() + page * pageBytes;
		if (dirty4[band] & pageMask) {
			decodeSlice<true>(row + x, base);
			dirty4[band] &= ~pageMask;
		}
	} else {
		const u32 parity = column & 1u;
		base = pages.get() + (2u + parity) * bankSize + (page >> 1u) * pageBytes;
		const u32 dirty = dirty8[parity][band] & pageMask;
		if (dirty) {
			const u32 first = 1u << column;
			if (dirty & first) decodeSlice<false>(row + x, base);
			if (dirty & ~first) decodeSlice<false>(row + ((x + 64u) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u)), base + 8u * tileBytes);
			dirty8[parity][band] &= ~pageMask;
		}
	}
	indices = base + gxGpuSoftwareTextureOffset(orX, orY);
}

void GxGpuSoftwareTextureCache::latch(GxGpuSoftwareState& software, u32 left, u32 top, u32 right, u32 bottom,
	u32 ext, u32 rowU, u32 rowV, u32 uStepX, u32 uStepY, u32 vStepX, u32 vStepY) {
	// Indexed texels are already stable. Direct and CLUT reads that alias this
	// primitive must also see the words at its start, independent of span size.
	if (mode < GX_GPU_TEXTURE_MODE_DIRECT16) {
		const u32 count = mode == GX_GPU_TEXTURE_MODE_PALETTE4 ? 16u : 256u;
		if (gxGpuVramRunsOverlap(clutIndex, count, left, right - left, GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u)
			&& gxGpuVramRunsOverlap(clutIndex >> 10u, 1u, top, bottom - top, gxGpuVramYAddressMask(ext) & rowMask)) {
			software.blocks.flush(software);
			std::copy_n(clut, count, clutLatch.data());
			clut = clutLatch.data();
		}
		return;
	}
	const u32 x = (page & 15u) << 6u;
	const u32 y = (page >> 4u) << 8u;
	const u32 orX = gxGpuTextureWindowOrX(window);
	TextureAxis u, v;
	u.project(rowU, uStepX, uStepY, right - left, bottom - top, andX, orX);
	if (!u.overlaps(x, left, right - left, GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u)) return;
	const u32 orY = gxGpuTextureWindowOrY(window);
	v.project(rowV, vStepX, vStepY, right - left, bottom - top, andY, orY);
	if (!v.overlaps(y, top, bottom - top, gxGpuVramYAddressMask(ext) & rowMask)) return;

	// All reads of this primitive use the same snapshot. Copy its projected
	// texels, not just the portion that intersects the destination.
	software.blocks.flush(software);
	for (u32 i = 0; i < u.count; ++i) {
		const auto [column, width] = u.runs[i];
		const u32 sourceX = (x + column) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u);
		const u32 first = gxGpuVramWrappedWidth(sourceX, width);
		for (u32 j = 0; j < v.count; ++j) {
			const auto [line, height] = v.runs[j];
			for (u32 row = line; row < line + height; ++row) {
				const u16* src = software.vram.data() + (y + row) * GX_GPU_VRAM_X_ADDRESS_PERIOD;
				u16* dst = directLatch.get() + row * 256u + column;
				std::copy_n(src + sourceX, first, dst);
				if (first != width) std::copy_n(src, width - first, dst + first);
			}
		}
	}
	direct = directLatch.get() + orY * 256u;
	directStride = 256u;
	directX = orX;
}

} // namespace bmsx
