#pragma once

#include "common/primitives.h"
#include "render/backend/software/gx_gpu_state.h"
#include "spec/gx/vram.h"

#include <cstddef>
#include <span>

namespace bmsx {

void loadGxGpuSoftwareVramBytes(
	GxGpuSoftwareState& software,
	std::span<const u8> source);

inline size_t gxGpuSoftwareVramIndex(
	const GxGpuSoftwareState& software,
	i32 x,
	i32 y) {
	const u32 wrappedX = static_cast<u32>(x) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u);
	const size_t logicalIndex =
		static_cast<size_t>(static_cast<u32>(y)) * static_cast<size_t>(GX_GPU_VRAM_X_ADDRESS_PERIOD)
		+ static_cast<size_t>(wrappedX);
	return logicalIndex & software.vramWordMask;
}

inline u16 gxGpuSoftwareRgb888WordToRgb555(u32 word) {
	return static_cast<u16>(((word & 0xffu) >> 3u)
		| ((((word >> 8u) & 0xffu) >> 3u) << 5u)
		| ((((word >> 16u) & 0xffu) >> 3u) << 10u));
}

inline u8 gxGpuSoftwareRgb555ChannelTo8(u32 channel) {
	return static_cast<u8>((channel << 3u) | (channel >> 2u));
}

inline u32 gxGpuSoftwareTextureModulationChannel5(u32 texture5, u32 vertex8, u32 ditherOffset) {
	const u32 channel5 = (((texture5 * vertex8) >> 4u) + ditherOffset) >> 3u;
	return channel5 < 31u ? channel5 : 31u;
}

inline void gxGpuSoftwareWriteMaskedVramWord(
	GxGpuSoftwareState& software,
	size_t index,
	u32 word,
	bool checkMaskBit,
	bool setMaskBit) {
	const u16 dstWord = software.vram[index];
	if (checkMaskBit && (dstWord & 0x8000u) != 0u) {
		return;
	}
	const u32 maskBit = setMaskBit ? 0x8000u : word & 0x8000u;
	software.vram[index] = static_cast<u16>((word & 0x7fffu) | maskBit);
}

inline u32 gxGpuSoftwareBlendRgb555(u32 sourceWord, u32 destinationWord, u32 blendMode) {
	u32 source = sourceWord | 0x8000u;
	u32 destination = destinationWord;
	u32 color;
	switch (blendMode) {
		case 0u:
			destination |= 0x8000u;
			color = ((source + destination) - ((source ^ destination) & 0x0421u)) >> 1u;
			break;
		case 1u: {
			destination &= 0x7fffu;
			const u32 sum = source + destination;
			const u32 carry = (sum - ((source ^ destination) & 0x8421u)) & 0x8420u;
			color = (sum - carry) | (carry - (carry >> 5u));
			break;
		}
		case 2u: {
			destination |= 0x8000u;
			source &= 0x7fffu;
			const u32 difference = destination - source + 0x108420u;
			const u32 borrow = (difference - ((destination ^ source) & 0x108420u)) & 0x108420u;
			color = (difference - borrow) & (borrow - (borrow >> 5u));
			break;
		}
		default: {
			destination &= 0x7fffu;
			source = ((source >> 2u) & 0x1ce7u) | 0x8000u;
			const u32 sum = source + destination;
			const u32 carry = (sum - ((source ^ destination) & 0x8421u)) & 0x8420u;
			color = (sum - carry) | (carry - (carry >> 5u));
			break;
		}
	}
	return color & 0x7fffu;
}

// The dither matrix: 0 to 7 in a 4 x 4 pattern, added to a colour before its low three bits are dropped.
// A colour whose low three bits are 0 keeps its level at every position.
constexpr u32 gxGpuSoftwareDitherOffset(i32 x, i32 y) {
	const u32 both = static_cast<u32>(x ^ y);
	return ((both & 1u) << 2u) | ((static_cast<u32>(y) & 1u) << 1u) | ((both >> 1u) & 1u);
}

inline void gxGpuSoftwareWriteRenderVramPixel(
	GxGpuSoftwareState& software,
	i32 x,
	i32 y,
	u32 r8,
	u32 g8,
	u32 b8,
	bool ditherEnabled,
	bool blendEnabled,
	u32 blendMode,
	bool checkMaskBit,
	bool setMaskBit) {
	u32 r = r8;
	u32 g = g8;
	u32 b = b8;
	if (ditherEnabled) {
		const u32 offset = gxGpuSoftwareDitherOffset(x, y);
		r += offset;
		g += offset;
		b += offset;
		r = r > 255u ? 255u : r;
		g = g > 255u ? 255u : g;
		b = b > 255u ? 255u : b;
	}
	const size_t index = gxGpuSoftwareVramIndex(software, x, y);
	const u32 dst = software.vram[index];
	if (checkMaskBit && (dst & 0x8000u)) return;
	u32 color = (r >> 3u) | ((g >> 3u) << 5u) | ((b >> 3u) << 10u);
	if (blendEnabled) color = gxGpuSoftwareBlendRgb555(color, dst, blendMode);
	software.vram[index] = static_cast<u16>(color | (setMaskBit ? 0x8000u : 0u));
}

} // namespace bmsx
