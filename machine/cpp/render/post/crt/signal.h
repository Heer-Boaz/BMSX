#pragma once

#include "common/clamp.h"

namespace bmsx::CRTPipeline {

constexpr f32 smoothstep(f32 edge0, f32 edge1, f32 x) {
	const f32 t = clamp((x - edge0) / (edge1 - edge0), 0.0f, 1.0f);
	return t * t * (3.0f - 2.0f * t);
}

constexpr u8 signalByte(f32 c) {
	return static_cast<u8>(clamp(c, 0.0f, 1.0f) * 255.0f + 0.5f);
}

constexpr f32 beamEdge(f32 contrast) {
	return smoothstep(0.01f, 0.05f, contrast);
}

constexpr f32 beamLight(f32 luminance) {
	return smoothstep(0.015f, 0.060f, luminance);
}

} // namespace bmsx::CRTPipeline
