#pragma once

#include "render/backend/gx_gpu_render_rules.h"

#include <array>

namespace bmsx {

struct GxGpuCommandStorage;
struct GxGpuSoftwareState;

struct GxGpuTriangleSpan {
	u16 left;
	u16 right;
	u16 y;
};

struct GxGpuTriangleSpans {
	// The separate B plane leaves U,V,R,G as one four-lane vector. All five
	// interpolators use the GX 20-bit Q12 accumulator, not a host float.
	using Attributes = std::array<u32, 4>;
	// Setup writes four rows at a time; count excludes the padded tail.
	// A fully clipped row has equal endpoints and emits no blocks.
	std::array<GxGpuTriangleSpan, GX_GPU_MAX_PRIMITIVE_HEIGHT> edges;
	alignas(16) std::array<Attributes, GX_GPU_MAX_PRIMITIVE_HEIGHT> uvrg;
	std::array<u32, GX_GPU_MAX_PRIMITIVE_HEIGHT> blue;
	Attributes dx;
	u32 blueDx;
	u16 solid;
	u32 count;
};

void drawGxGpuSoftwarePolygon(GxGpuSoftwareState& software, const GxGpuCommandStorage& commandBuffer, size_t commandIndex);

} // namespace bmsx
