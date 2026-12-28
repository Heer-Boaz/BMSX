#pragma once

#include "render/backend/software/gx_gpu_blocks.h"

namespace bmsx {

struct GxGpuCommandStorage;
struct GxGpuSprite;

using GxGpuSpriteSetup = void (*)(GxGpuSoftwareState&, const GxGpuSprite&);
extern const std::array<GxGpuBlockHandler<GxGpuSpriteSetup>, GX_SPRITE_BLOCK_STATES> gxGpuSpriteHandlers;

namespace gx_gpu_block_detail {

void fillSprite(GxGpuSoftwareState& software, const GxGpuSprite& sprite);
void setupSolidSprite(GxGpuSoftwareState& software, const GxGpuSprite& sprite);
void setupDirectSprite(GxGpuSoftwareState& software, const GxGpuSprite& sprite);
template<bool FourBit>
void setupIndexedSprite(GxGpuSoftwareState& software, const GxGpuSprite& sprite);

} // namespace gx_gpu_block_detail

void drawGxGpuSoftwareSprite(GxGpuSoftwareState& software, const GxGpuCommandStorage& commands, size_t index);

} // namespace bmsx
