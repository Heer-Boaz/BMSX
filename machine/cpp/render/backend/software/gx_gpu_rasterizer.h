#pragma once

#include "common/primitives.h"

#include <cstddef>

namespace bmsx {

struct GxGpuCommandStorage;
struct GxGpuSoftwareState;

void drawGxGpuSoftwareRectangle(
	GxGpuSoftwareState& software,
	const GxGpuCommandStorage& commandBuffer,
	size_t commandIndex,
	i32 x0,
	i32 y0,
	u32 width,
	u32 height,
	u32 colorWord);
void drawGxGpuSoftwareTexturedRectangle(
	GxGpuSoftwareState& software,
	const GxGpuCommandStorage& commandBuffer,
	size_t commandIndex,
	i32 x0,
	i32 y0,
	u32 width,
	u32 height,
	u32 colorWord,
	u32 textureWord);
void drawGxGpuSoftwareLineSegment(
	GxGpuSoftwareState& software,
	const GxGpuCommandStorage& commandBuffer,
	size_t commandIndex,
	i32 x0,
	i32 y0,
	u32 color0,
	i32 x1,
	i32 y1,
	u32 color1);

} // namespace bmsx
