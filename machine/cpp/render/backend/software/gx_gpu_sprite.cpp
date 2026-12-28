#include "render/backend/software/gx_gpu_sprite.h"

#include "common/endian.h"
#include "machine/devices/gx/gpu_command_storage.h"
#include "render/backend/software/gx_gpu_block_lanes.h"
#include "render/backend/software/gx_gpu_state.h"
#include "render/backend/software/gx_gpu_vram.h"

#include <algorithm>
#include <array>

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

#if defined(__ARM_NEON) || defined(__SSE2__)
// Keep consecutive texels in registers through the RGB555 write. As in
// DuckStation, the last vector covers the rest of the run with a width mask.
struct SpriteRun {
	u32 target, source, whole;
	i32 overlap = 0;
	u32 keep = 0u;
	u32 turn = 0u;

	SpriteRun(u32 offset, u32 start, u32 width, u32 stride, bool flip)
		: target(offset), source(start), whole(width & ~(GX_GPU_BLOCK_PIXELS - 1u)) {
		const u32 tail = width - whole;
		if (!tail) return;
		u32 back = GX_GPU_BLOCK_PIXELS - tail;
		if (whole) {
			// Slide the last vector over its predecessor, preserving the overlap.
			overlap = back;
		} else {
			// Fit the first vector on each physical row. The load and store
			// can move by different amounts only at opposite row boundaries.
			const u32 x = offset & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u);
			const u32 sx = flip ? stride - 1u - start : start;
			const u32 room = std::min(GX_GPU_VRAM_X_ADDRESS_PERIOD - x, stride - sx);
			const u32 shift = GX_GPU_BLOCK_PIXELS - std::min(room, GX_GPU_BLOCK_PIXELS);
			back = std::min(shift, x);
			const u32 sourceBack = std::min(shift, sx);
			target -= back;
			source = flip ? start + sourceBack : start - sourceBack;
			turn = (sourceBack - back) & 7u;
		}
		keep = 0xffu ^ (((1u << tail) - 1u) << back);
	}
};

PixelLanes reverseSpritePixels(PixelLanes pixels) {
#if defined(__ARM_NEON)
	pixels = vrev64q_u16(pixels);
	return vextq_u16(pixels, pixels, 4);
#else
	pixels = _mm_shufflelo_epi16(_mm_shufflehi_epi16(pixels, 0x1b), 0x1b);
	return _mm_shuffle_epi32(pixels, 0x4e);
#endif
}

// Rotate valid words in-lane when the physical row edge dictates the store address.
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
	constexpr u16 check = Check ? 0x8000u : 0u;
	const auto mask = splatWord(sprite.mask);
	const auto solid = splatWord(tile);
	const PixelLanes zero{};
	const auto red = splatGain(gain);
	const auto green = splatGain(gain >> 8u);
	const auto blue = splatGain(gain >> 16u);
	u16* const vram = software.vram.data();
	const u32 wordMask = software.vramWordMask;
	const u32 pitch = GX_GPU_VRAM_X_ADDRESS_PERIOD << sprite.lineShift;
	// Both pitches (VRAM and the overlap latch) are powers of two.
	// Keep V, its step and its window bits in word offsets throughout.
	// A reversed cursor counts from the exclusive end, so the final
	// decrement still lands within the source row.
	const auto* base = cache.direct;
	if constexpr (Flip) ++base;
	const u32 stride = cache.directStride;
	const u32 window = (cache.andY * stride) | (stride - 1u);
	const u32 dv = Textured ? sprite.dv * stride : 0u;
	const u32 whole = run.whole, keepBits = run.keep;
	const auto overlap = run.overlap;
	const auto edge = keepBits ? blockMask(keepBits) : zero;
	u32 offset = run.target;
	u32 address = Textured ? sprite.v * stride + run.source : 0u;
	for (u32 rows = sprite.rows; rows; --rows, offset += pitch) {
		u16* target = vram + (offset & wordMask);
		const u16* source;
		if constexpr (Textured) {
			source = base + (address & window);
			address += dv;
		}
		const auto emit = [&]<bool Edge>() {
			auto pixels = solid;
			auto keep = zero;
			if constexpr (Textured) {
				const u16* texels = Flip ? source - GX_GPU_BLOCK_PIXELS : source;
#if defined(__ARM_NEON)
				pixels = vld1q_u16(texels);
#else
				pixels = _mm_loadu_si128(reinterpret_cast<const __m128i*>(texels));
#endif
				if constexpr (Flip) pixels = reverseSpritePixels(pixels);
				if constexpr (Edge) {
					if (run.turn) pixels = alignSpriteEdge(pixels, run.turn);
					keep = textureMask(edge, pixels);
				} else {
#if defined(__ARM_NEON)
					keep = vceqq_u16(pixels, zero);
#else
					keep = _mm_cmpeq_epi16(pixels, zero);
#endif
				}
				if constexpr (Modulate) pixels = modulateTexture<false>(pixels, red, green, blue, zero);
			} else if constexpr (Edge) {
				keep = edge;
			}
			writeBlock<Textured, Blend, Mode>(target, pixels, keep, check, mask, Edge ? keepBits : 0u);
		};
		for (u32 left = whole; left; left -= GX_GPU_BLOCK_PIXELS) {
			emit.template operator()<false>();
			target += GX_GPU_BLOCK_PIXELS;
			if constexpr (Flip) source -= GX_GPU_BLOCK_PIXELS;
			else if constexpr (Textured) source += GX_GPU_BLOCK_PIXELS;
		}
		if (keepBits) {
			target -= overlap;
			if constexpr (Textured) source += Flip ? overlap : -overlap;
			emit.template operator()<true>();
		}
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
	const u32 stride = textured ? cache.directStride : GX_GPU_VRAM_X_ADDRESS_PERIOD;
#if defined(__ARM_NEON) || defined(__SSE2__)
	const auto& drivers = textured ? directDrivers[modulate][flip] : linearHandlers<false, false, false>;
	const auto vectorDriver = drivers[check != 0u][blend ? 1u + mode : 0u];
#else
	const i32 step = flip ? -1 : 1;
	const u32 startV = textured ? sprite.v * stride : 0u;
	const u32 dv = textured ? sprite.dv * stride : 0u;
	const u32 window = (cache.andY * stride) | (stride - 1u);
#endif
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
		u32 offset = targetBase + left;
		u32 address = startV + start;
		for (u32 rows = sprite.rows; rows; --rows, offset += pitch) {
			u16* target = software.vram.data() + (offset & software.vramWordMask);
			if (!textured) {
				for (u32 x = 0; x < count; ++x) gxGpuSoftwareWriteRgb555(target[x], sprite.solid, blend, mode, check, mask);
				continue;
			}
			const u16* source = cache.direct + (address & window);
			address += dv;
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

#if defined(__ARM_NEON)
// PCSX-ReARMed texture_sprite_blocks_8bpp: schedule four independent
// CLUT loads before packing their words. On Thumb-2 the halfword loads
// scale byte indices directly. Transfer a complete D register at once,
// interleaving the destination mask test with the palette reads.
inline PixelLanes loadSprite8(const u16* clut, const u8* indices,
	PixelLanes old, PixelLanes check, PixelLanes edge, PixelLanes& keep) {
	u32 low = readLE32(indices), high = readLE32(indices + 4);
#if defined(__thumb2__)
	u32 a, b, c;
	PixelLanes pixels;
	asm(
		"uxtb %[a], %[lo]\n"
		"ubfx %[b], %[lo], #8, #8\n"
		"vtst.16 %q[k], %q[o], %q[m]\n"
		"ubfx %[c], %[lo], #16, #8\n"
		"lsr %[lo], %[lo], #24\n"
		"ldrh %[a], [%[p], %[a], lsl #1]\n"
		"ldrh %[b], [%[p], %[b], lsl #1]\n"
		"ldrh %[c], [%[p], %[c], lsl #1]\n"
		"ldrh %[lo], [%[p], %[lo], lsl #1]\n"
		"orr %[a], %[a], %[b], lsl #16\n"
		"uxtb %[b], %[hi]\n"
		"orr %[c], %[c], %[lo], lsl #16\n"
		"ubfx %[lo], %[hi], #8, #8\n"
		"vmov %e[d], %[a], %[c]\n"
		"ldrh %[b], [%[p], %[b], lsl #1]\n"
		"ubfx %[a], %[hi], #16, #8\n"
		"ldrh %[lo], [%[p], %[lo], lsl #1]\n"
		"lsr %[hi], %[hi], #24\n"
		"ldrh %[a], [%[p], %[a], lsl #1]\n"
		"ldrh %[hi], [%[p], %[hi], lsl #1]\n"
		"orr %[b], %[b], %[lo], lsl #16\n"
		"orr %[a], %[a], %[hi], lsl #16\n"
		"vmov %f[d], %[b], %[a]\n"
		"vorr %q[k], %q[k], %q[edge]"
		: [d] "=&w"(pixels), [k] "=&w"(keep), [lo] "+&r"(low), [hi] "+&r"(high),
		  [a] "=&r"(a), [b] "=&r"(b), [c] "=&r"(c)
		: [p] "r"(clut), [o] "w"(old), [m] "w"(check), [edge] "w"(edge),
		  "m"(*reinterpret_cast<const u16(*)[256]>(clut)));
	return pixels;
#else
	keep = vorrq_u16(edge, vtstq_u16(old, check));
	const auto gather = [clut](u32 word) {
		const u32 a = gxGpuPair16(clut[word & 255u], clut[(word >> 8u) & 255u]);
		const u32 b = gxGpuPair16(clut[(word >> 16u) & 255u], clut[word >> 24u]);
		return vcreate_u16(a | (static_cast<u64>(b) << 32u));
	};
	return vcombine_u16(gather(low), gather(high));
#endif
}
#endif

// A 4-bit palette fits in NEON's 16-byte tables, one per output plane.
// Match gpu_neon's paired tile rows, finishing each half directly in VRAM.
// Mirroring and row-edge rotations use the individual eight-lane columns.
#if defined(__ARM_NEON) || defined(__SSE2__)
template<bool Table, bool Modulate, bool Blend, u32 Mode>
void drawIndexedSprite(GxGpuSoftwareState& software, const GxGpuSprite& sprite) {
	const auto& cache = software.textureCache;
	const auto* clut = cache.clut;
	const auto mask = splatWord(sprite.mask);
	const u16 check = sprite.check;
	const u32 gain = Modulate ? sprite.modulation : 0u;
	const PixelLanes zero{};
	const auto red = splatGain(gain);
	const auto green = splatGain(gain >> 8u);
	const auto blue = splatGain(gain >> 16u);
#if defined(__ARM_NEON)
	const u32 wordMask = software.vramWordMask;
	uint8x16_t low, high, visible;
	if constexpr (Table) {
		auto a = vld1q_u16(clut);
		auto b = vld1q_u16(clut + 8);
		if constexpr (Modulate) {
			// SpriteLitClut in gpu_unai lights a small palette once. Keep
			// zero detection separate: a lit black texel can still write.
			visible = vcombine_u8(vmovn_u16(vcgtq_u16(a, zero)), vmovn_u16(vcgtq_u16(b, zero)));
			a = modulateTexture<false>(a, red, green, blue, zero);
			b = modulateTexture<false>(b, red, green, blue, zero);
		}
		const auto words = vuzpq_u8(vreinterpretq_u8_u16(a), vreinterpretq_u8_u16(b));
		low = words.val[0];
		high = words.val[1];
	}
	// Masked lanes carry index 0xff. VTBL returns zero for those lanes in
	// both the palette and the original-texel visibility table.
	const auto drawTable = [&](u16* target, uint8x8_t indices) {
		const auto old = vld1q_u16(target);
		const auto bytes = vzip_u8(lookupBytes(low, indices), lookupBytes(high, indices));
		const auto pixels = vreinterpretq_u16_u8(vcombine_u8(bytes.val[0], bytes.val[1]));
		auto keep = vtstq_u16(old, splatWord(check));
		if constexpr (Modulate) {
			const auto write = vmovl_s8(vreinterpret_s8_u8(lookupBytes(visible, indices)));
			keep = vornq_u16(keep, vreinterpretq_u16_s16(write));
		} else keep = textureMask(keep, pixels);
		storeBlock<true, Blend, Mode>(target, old, pixels, keep, mask);
	};
#endif
	auto* const vram = software.vram.data();
	const u32 pitch = GX_GPU_VRAM_X_ADDRESS_PERIOD << sprite.lineShift;
	const u32 andY = gxGpuSoftwareTextureOffset(0u, cache.andY);
	const u32 startV = gxGpuSoftwareTextureOffset(0u, sprite.v);
	const u32 y = gxGpuSoftwareVramIndex(software, 0, sprite.y);
	const u32 flip = sprite.flipX;
	const u32 dv = gxGpuSoftwareTextureRowStep(sprite.dv);
	for (u32 left = 0; left < sprite.width;) {
		const u32 u = sprite.u + left;
		const u32 phase = u & 7u;
		const u32 x = sprite.x + left;
		const auto* column = cache.indices + gxGpuSoftwareTextureOffset((u ^ flip) & cache.andX & ~7u, 0u);
		const u32 remaining = sprite.width - left;
#if defined(__ARM_NEON)
		const uint8x8_t lanes = {0, 1, 2, 3, 4, 5, 6, 7};
		if constexpr (Table) {
			if (!(flip | (u & 8u)) && x >= phase && remaining >= 16u - phase) {
				u32 offset = y + x - phase;
				u32 v = startV;
				const auto skipLeft = vclt_u8(lanes, vdup_n_u8(phase));
				// E2 can map both halves of a 16-texel tile to the same eight indices.
				const auto* second = column + (cache.andX & 8u);
				for (u32 rows = sprite.rows; rows; --rows, offset += pitch, v = (v + dv) & ~0xf00u) {
					const auto row = v & andY;
					__builtin_prefetch(vram + ((offset + pitch) & wordMask));
					drawTable(vram + offset, vorr_u8(vld1_u8(column + row), skipLeft));
					drawTable(vram + offset + 8u, vld1_u8(second + row));
				}
				left += 16u - phase;
				continue;
			}
		}
#endif
		const u32 count = std::min(remaining, GX_GPU_BLOCK_PIXELS - phase);
		const i32 alignedX = static_cast<i32>(x) - static_cast<i32>(phase);
		const u32 dx = std::clamp<i32>(alignedX, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD - GX_GPU_BLOCK_PIXELS);
		const u32 first = x - dx;
		const u32 turn = (phase - first) & 7u;
		const u32 keepBits = 0xffu ^ (((1u << count) - 1u) << first);
		const auto edge = blockMask(keepBits);
#if defined(__ARM_NEON)
		const auto order = vand_u8(veor_u8(vadd_u8(lanes, vdup_n_u8(turn)), vdup_n_u8(flip)), vdup_n_u8(7u));
		const auto words = vzip_u8(vshl_n_u8(order, 1), vsli_n_u8(vdup_n_u8(1u), order, 1));
#endif
		u32 offset = y + dx;
		u32 v = startV;
		for (u32 rows = sprite.rows; rows; --rows, offset += pitch, v = (v + dv) & ~0xf00u) {
			const auto* source = column + (v & andY);
			auto* target = vram + offset;
			PixelLanes pixels, keep;
#if defined(__ARM_NEON)
			if constexpr (Table) {
				__builtin_prefetch(vram + ((offset + pitch) & wordMask));
				const auto select = vorr_u8(order, vmovn_u16(edge));
				drawTable(target, vtbx1_u8(select, vld1_u8(source), select));
			} else {
				const auto old = vld1q_u16(target);
				pixels = loadSprite8(clut, source, old, splatWord(check), edge, keep);
				if (turn | flip) {
					const auto colors = vreinterpretq_u8_u16(pixels);
					pixels = vreinterpretq_u16_u8(vcombine_u8(lookupBytes(colors, words.val[0]), lookupBytes(colors, words.val[1])));
				}
				keep = textureMask(keep, pixels);
				if constexpr (Modulate) pixels = modulateTexture<false>(pixels, red, green, blue, zero);
				storeBlock<true, Blend, Mode>(target, old, pixels, keep, mask);
			}
#else
			pixels = _mm_setr_epi16(
				clut[source[0]], clut[source[1]], clut[source[2]], clut[source[3]],
				clut[source[4]], clut[source[5]], clut[source[6]], clut[source[7]]);
			if (flip) pixels = reverseSpritePixels(pixels);
			if (turn) pixels = alignSpriteEdge(pixels, turn);
			keep = textureMask(edge, pixels);
			if constexpr (Modulate) pixels = modulateTexture<false>(pixels, red, green, blue, zero);
			writeBlock<true, Blend, Mode>(target, pixels, keep, check, mask, keepBits);
#endif
		}
		left += count;
	}
}

template<bool Table, bool Modulate>
constexpr std::array indexedDrivers = {
	drawIndexedSprite<Table, Modulate, false, 0>,
	drawIndexedSprite<Table, Modulate, true, 0>,
	drawIndexedSprite<Table, Modulate, true, 1>,
	drawIndexedSprite<Table, Modulate, true, 2>,
	drawIndexedSprite<Table, Modulate, true, 3>,
};

template<bool Table>
constexpr std::array indexedHandlers = {indexedDrivers<Table, false>, indexedDrivers<Table, true>};
#else
void drawIndexedSprite(GxGpuSoftwareState& software, const GxGpuSprite& sprite, bool modulate, bool blend, u32 mode) {
	const auto& cache = software.textureCache;
	const i32 step = sprite.flipX ? -1 : 1;
	const u32 andY = gxGpuSoftwareTextureOffset(0u, cache.andY);
	const u32 startV = gxGpuSoftwareTextureOffset(0u, sprite.v);
	const u32 dv = gxGpuSoftwareTextureRowStep(sprite.dv);
	const u32 pitch = GX_GPU_VRAM_X_ADDRESS_PERIOD << sprite.lineShift;
	const u32 targetBase = gxGpuSoftwareVramIndex(software, sprite.x, sprite.y);
	// E2 can fix bit 3, but never changes the low three U bits.
	const u32 columnMask = cache.andX & 15u;
	for (u32 left = 0; left < sprite.width;) {
		const u32 u = sprite.u + left;
		const u32 count = std::min(sprite.width - left, columnMask + 1u - (u & columnMask));
		const auto* column = cache.indices + gxGpuSoftwareTextureOffset((u ^ sprite.flipX) & cache.andX, 0u);
		u32 offset = targetBase + left;
		u32 v = startV;
		for (u32 rows = sprite.rows; rows; --rows, offset += pitch, v = (v + dv) & ~0xf00u) {
			const auto* source = column + (v & andY);
			auto* target = software.vram.data() + offset;
			for (u32 x = 0; x < count; ++x) {
				const u16 texel = cache.clut[source[static_cast<i32>(x) * step]];
				if (!texel) continue;
				const u16 pixel = modulate ? gxGpuSoftwareModulateTexture(texel, sprite.modulation, 0u) : texel;
				gxGpuSoftwareWriteRgb555(target[x], pixel, blend && (texel & 0x8000u), mode, sprite.check, sprite.mask);
			}
		}
		left += count;
	}
}
#endif

} // namespace

template<bool Textured>
void drawGxGpuSoftwareSprite(GxGpuSoftwareState& software, const GxGpuCommandStorage& commands, size_t index,
	i32 x, i32 y, u32 size, u32 texture, u32 mode) {
	const u32 start = commands.commandWordStart[index];
	const u32 opcode = commands.commandOpcode[index];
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
	const u32 mask = commands.commandMaskBitModeWord[index];
	const u32 color = commands.words[start] & 0xffffffu;
	const bool blend = gxGpuCommandSemiTransparencyEnabled(opcode);
	const u32 blendMode = gxGpuDrawModeTransparencyMode(mode);
	const u32 width = right - left;
	const u32 rows = ((bottom - top - 1) >> lineShift) + 1;
	const bool dot = width == 1u && rows == 1u;
	software.blocks.flush(software);

	GxGpuSprite sprite;
	auto& cache = software.textureCache;
	bool modulate = false;
	if constexpr (Textured) {
		modulate = !gxGpuCommandRawTextureEnabled(opcode) && color != 0x808080u;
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
			cache.select(software, mode, texture, window, ext);
			if (cache.invalidate(left, top, right, bottom, ext)) {
				cache.latch(software, left, top, right, bottom, ext,
					u * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, v * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
					du * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, 0u, 0u, dv * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE);
			}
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
		const bool translucent = blend && (!Textured || (pixel & 0x8000u));
		if (gxGpuSoftwareWriteRgb555(software.vram[target], pixel, translucent, blendMode, check, set)) cache.invalidateWord(target);
		return;
	}
	sprite.x = left;
	sprite.y = top;
	sprite.width = width;
	sprite.rows = rows;
	sprite.lineShift = lineShift;
	sprite.check = check;
	sprite.mask = set;
	if constexpr (!Textured) {
		cache.invalidate(left, top, right, bottom, ext);
		drawLinearSprite(software, sprite, false, false, blend, blendMode);
		return;
	}
	sprite.modulation = color;
	const u32 format = gxGpuDrawModeTextureMode(mode);
	if (format < GX_GPU_TEXTURE_MODE_DIRECT16) {
#if defined(__ARM_NEON) || defined(__SSE2__)
#if defined(__ARM_NEON)
		const auto& handlers = format == GX_GPU_TEXTURE_MODE_PALETTE4 ? indexedHandlers<true> : indexedHandlers<false>;
#else
		const auto& handlers = indexedHandlers<false>;
#endif
		const auto driver = handlers[modulate][blend ? 1u + blendMode : 0u];
#endif
		// 1024 logical rows can cross the 512-row physical seam once.
		// Keep the original source latch and advance V across that seam.
		const u32 first = gxGpuSoftwareVramIndex(software, 0, top);
		const u32 available = ((software.vramWordMask - first) >> (10u + lineShift)) + 1u;
		sprite.rows = std::min(rows, available);
		u32 remaining = rows;
		for (;;) {
#if defined(__ARM_NEON) || defined(__SSE2__)
			driver(software, sprite);
#else
			drawIndexedSprite(software, sprite, modulate, blend, blendMode);
#endif
			remaining -= sprite.rows;
			if (!remaining) return;
			sprite.y += sprite.rows << lineShift;
			sprite.v += sprite.rows * sprite.dv;
			sprite.rows = remaining;
		}
	}
	drawLinearSprite(software, sprite, true, modulate, blend, blendMode);
}

template void drawGxGpuSoftwareSprite<true>(GxGpuSoftwareState&, const GxGpuCommandStorage&, size_t, i32, i32, u32, u32, u32);
template void drawGxGpuSoftwareSprite<false>(GxGpuSoftwareState&, const GxGpuCommandStorage&, size_t, i32, i32, u32, u32, u32);

} // namespace bmsx
