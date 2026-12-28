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

#if BMSX_GLES2_SOFTWARE_GX
void scanoutGxGpuDisplayTexture(
	const GxGpuSoftwareState& software,
	u32* pixels,
	i32 stride,
	i32 rows,
	const GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout
);
#endif

} // namespace bmsx
