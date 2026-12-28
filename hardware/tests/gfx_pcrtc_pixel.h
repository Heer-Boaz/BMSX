#pragma once

#include "machine/devices/gx/gpu_pcrtc.h"
#include "render/backend/pass/library.h"
#include "render/backend/software/gx_gpu_scanout.h"
#include "render/backend/software/gx_gpu_vram.h"
#include "render/shared/solid_pixels.h"

namespace bmsx {

// Present one sample from each covered circuit. Both PMODE selection and the
// actual pixel operations run through the same public path as a software frame.
inline u32 scanPixel(const GxGpuSoftwareState& image, u32 pmode, u32 background, u32 inside,
	u32 x1, u32 y1, u32 x2, u32 y2) {
	auto words = GX_GPU_PCRTC_RESET_CONFIG_WORDS;
	words[GX_GPU_PCRTC_PMODE_LOW] = pmode & (~3u | inside);
	words[GX_GPU_PCRTC_BGCOLOR_LOW] = background;
	words[GX_GPU_PCRTC_DISPLAY1_LOW] = words[GX_GPU_PCRTC_DISPLAY2_LOW] = 0u;
	words[GX_GPU_PCRTC_DISPLAY1_HIGH] = words[GX_GPU_PCRTC_DISPLAY2_HIGH] = 0u;
	GxGpuPcrtcScanout scanout;
	scanout.update(words, GxGpuPcrtcTiming{}, 0);
	// These are post-window coordinates, not 11-bit DISPFB register fields.
	scanout.circuits[0].framebufferX = x1;
	scanout.circuits[0].framebufferY = y1;
	scanout.circuits[1].framebufferX = x2;
	scanout.circuits[1].framebufferY = y2;
	u32 argb, rgba;
	scanoutGxGpuSoftwareVram(image, &argb, 1, GxGpuPipelineState{1, 1}, scanout);
	writeSolidRgba8Pixels(reinterpret_cast<u8*>(&rgba), sizeof(rgba), argb);
	return rgba;
}

} // namespace bmsx
