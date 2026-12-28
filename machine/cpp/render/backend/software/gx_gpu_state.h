#pragma once

#include "common/primitives.h"
#include "render/backend/software/gx_gpu_blocks.h"
#include "render/backend/software/gx_gpu_triangle.h"
#include "render/backend/software/gx_gpu_texture_cache.h"

#include <cstddef>
#include <span>
#include <vector>

namespace bmsx {

struct GxGpuSoftwareState {
	explicit GxGpuSoftwareState(size_t vramByteCount)
		: vramWordMask((vramByteCount >> 1u) - 1u)
		, textureCache(vramByteCount) {
	}

	std::span<u16> vram;
	size_t vramWordMask;
	GxGpuSoftwareTextureCache textureCache;
	std::vector<std::vector<u16>> vramCheckpoints;
	size_t processedCommandCount = 0u;
	u32 processedCommandSerial = 0u;
	u64 vramSerial = 0u;
	GxGpuBlockBuffer blocks;
	GxGpuTriangleSpans triangle;
};

} // namespace bmsx
