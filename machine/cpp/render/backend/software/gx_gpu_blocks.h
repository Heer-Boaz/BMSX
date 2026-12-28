#pragma once

#include "render/backend/gx_gpu_render_rules.h"

#include <array>

namespace bmsx {

struct GxGpuSoftwareState;

// PCSX-ReARMed's gpu_neon stages operate on one cache line at a time. Setup
// produces tile indices or direct VRAM offsets; texturing replaces them
// with RGB555 words. All primitives keep lane coverage in drawMask until
// the final write. Destination addresses are VRAM words.
inline constexpr u32 GX_GPU_BLOCK_PIXELS = 8;
inline constexpr u32 GX_GPU_BLOCK_BATCH = 64;
inline constexpr u32 GX_GPU_BLOCK_ROW = GX_GPU_VRAM_X_ADDRESS_PERIOD / GX_GPU_BLOCK_PIXELS;

// Coverage depends on the block origin (framebuffer or texture aligned).
// The exclusive end of a full final block leaves all eight lanes writable.
inline constexpr u32 gxGpuBlockRightMask(u32 end) {
	return (0xffu << (((end - 1u) & 7u) + 1u)) & 0xffu;
}

struct alignas(64) GxGpuRenderBlock {
	union {
		u32 addresses[GX_GPU_BLOCK_PIXELS];
		u16 samples[GX_GPU_BLOCK_PIXELS];
	};
	union {
		u8 colors[3][GX_GPU_BLOCK_PIXELS];
		u16 pixels[GX_GPU_BLOCK_PIXELS];
	};
	u32 drawMask;
	u32 target;
};
static_assert(sizeof(GxGpuRenderBlock) == 64);

using GxGpuBlockStage = void (*)(GxGpuSoftwareState&);

struct GxGpuBlockStages {
	GxGpuBlockStage texture;
	GxGpuBlockStage shade;
	GxGpuBlockStage blend;
};

struct GxGpuTriangleHandler {
	GxGpuBlockStage setup;
	GxGpuBlockStages output;
};

struct GxGpuBlockBuffer {
	// Keep a whole row together even when it exceeds the normal batch size.
	std::array<GxGpuRenderBlock, GX_GPU_BLOCK_ROW> data;
	const GxGpuBlockStages* handler = nullptr;
	u32 count = 0;
	u32 color = 0;
	u16 mask = 0;

#if defined(BMSX_PLATFORM_SNESMINI)
	void flush(GxGpuSoftwareState& software) __asm__("bmsx_gx_flush_blocks");
#else
	void flush(GxGpuSoftwareState& software);
#endif
	GxGpuRenderBlock* reserve(GxGpuSoftwareState& software, u32 size) {
		if (count + size > GX_GPU_BLOCK_BATCH) flush(software);
		auto* first = data.data() + count;
		count += size;
		return first;
	}
	void select(GxGpuSoftwareState& software, const GxGpuBlockStages& next, u32 flatColor, u32 maskBitMode);
};

enum GxGpuBlockState : u32 {
	GX_BLOCK_MODULATE = 1u,
	GX_BLOCK_BLEND = 2u,
	GX_BLOCK_TEXTURE = 4u,
	GX_BLOCK_CHECK_MASK = 8u,
	GX_BLOCK_BLEND_SHIFT = 4u,
	GX_BLOCK_TEXTURE_SHIFT = 6u,
	GX_INDEXED_SPRITE_STATES = 128u,
	GX_BLOCK_DITHER = 256u,
	GX_BLOCK_SHADE = 512u,
	GX_BLOCK_STATES = 1024u,
};

// The four GP0 blend modes and the two indexed/direct formats are independent
// axes of the stage table. Keep unused state out of the batching key.
inline u32 gxGpuBlockState(u32 opcode, u32 drawMode, u32 maskBitMode, bool polygon, u32 color) {
	u32 state = gxGpuMaskBitCheckBeforeDraw(maskBitMode) ? GX_BLOCK_CHECK_MASK : 0u;
	if (gxGpuCommandSemiTransparencyEnabled(opcode)) {
		state |= GX_BLOCK_BLEND | (gxGpuDrawModeTransparencyMode(drawMode) << GX_BLOCK_BLEND_SHIFT);
	}
	const bool textured = gxGpuCommandTextureEnabled(opcode);
	const bool gouraud = polygon && gxGpuCommandGouraud(opcode);
	// A neutral factor produces 8 * texel before the GX 0..7 dither.
	// Unlike signed PSX dither, it cannot change the high five bits.
	const bool raw = textured && (gxGpuCommandRawTextureEnabled(opcode) || (!gouraud && color == 0x808080u));
	if (textured) {
		state |= GX_BLOCK_TEXTURE | (gxGpuDrawModeTextureMode(drawMode) << GX_BLOCK_TEXTURE_SHIFT);
		if (!raw) state |= GX_BLOCK_MODULATE;
	}
	if (polygon && !raw) {
		if (gouraud) state |= GX_BLOCK_SHADE;
		if (gxGpuDitheredPolygon(drawMode, opcode)) state |= GX_BLOCK_DITHER;
	}
	return state;
}

extern const std::array<GxGpuTriangleHandler, GX_BLOCK_STATES> gxGpuTriangleHandlers;
extern const std::array<GxGpuBlockStages, GX_INDEXED_SPRITE_STATES> gxGpuIndexedSpriteStages;

} // namespace bmsx
