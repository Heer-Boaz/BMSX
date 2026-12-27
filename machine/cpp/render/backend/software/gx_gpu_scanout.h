#pragma once

#include "common/primitives.h"

namespace bmsx {

struct GxGpuPcrtcScanout;
struct GxGpuPipelineState;
struct GxGpuSoftwareState;

void scanoutGxGpuSoftwareVram(
	const GxGpuSoftwareState& software,
	u32* pixels,
	i32 pixelsPerRow,
	const GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout
);

} // namespace bmsx
