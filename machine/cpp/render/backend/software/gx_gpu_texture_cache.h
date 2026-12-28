#pragma once

#include "common/primitives.h"
#include "spec/gx/vram.h"

#include <array>
#include <memory>

namespace bmsx {

struct GxGpuSoftwareState;

// Indexed pages are 16 x 16 tiles of 16 x 16 byte indices. The low byte
// addresses a texel within the tile, the high byte addresses the tile.
constexpr u32 gxGpuSoftwareTextureOffset(u32 u, u32 v) {
	return (u & 15u) | ((v & 15u) << 4u) | ((u & 240u) << 4u) | ((v & 240u) << 8u);
}

// V occupies bits 4..7 and 12..15. Fill the intervening X bits for
// carry on positive steps; leave them clear for borrow on reverse steps.
constexpr u32 gxGpuSoftwareTextureRowStep(i32 dv) {
	return dv * 16 + (dv > 0 ? 0xf00 : 0);
}

struct GxGpuSoftwareTextureCache {
	explicit GxGpuSoftwareTextureCache(size_t vramByteCount);

	void clear();
	void select(GxGpuSoftwareState& software, u32 drawModeWord, u32 textureWord, u32 textureWindowWord, u32 vramYAddressExtensionWord);
	void latch(GxGpuSoftwareState& software, u32 left, u32 top, u32 right, u32 bottom, u32 vramYAddressExtensionWord,
		u32 rowU, u32 rowV, u32 uStepX, u32 uStepY, u32 vStepX, u32 vStepY);
	void invalidateWord(u32 index);
	// Returns whether a texture or CLUT still sampled from VRAM may alias.
	bool invalidate(u32 left, u32 top, u32 right, u32 bottom, u32 vramYAddressExtensionWord);
	void update(const u16* vram, u32 x, u32 y, u32 width, u32 height, u32 vramYAddressExtensionWord);

	const u8* indices = nullptr;
	const u16* clut = nullptr;
	const u16* direct = nullptr;
	u32 directX = 0u;
	u32 directStride = 0u;
	u32 andX = 0u;
	u32 andY = 0u;

private:
	bool dirtySources(u32 band, u32 mask);

	// One bit per physical 64-word x 256-row slice. An 8-bit slice can
	// belong to two pages, one starting at each parity of the column.
	using PageMask = std::array<u16, GX_GPU_VRAM_Y_ADDRESS_PERIOD / 256u>;
	PageMask dirty4;
	std::array<PageMask, 2> dirty8;
	std::unique_ptr<u8[]> pages;
	u32 bankSize;
	u32 rowMask;
	bool active;
	u32 mode = 0u;
	u32 page = 0u;
	u32 pageMask = 0u;
	u32 clutIndex = 0u;
	u32 clutMask = 0u;
	u32 window = 0u;

	std::unique_ptr<u16[]> directLatch;
	std::array<u16, 256> clutLatch;
};

} // namespace bmsx
