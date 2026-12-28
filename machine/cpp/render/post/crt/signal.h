#pragma once

#include "common/clamp.h"

namespace bmsx::CRTPipeline {

template<typename F>
constexpr F smoothstep(f32 edge0, f32 edge1, F x) {
	const F v = (x - edge0) * (1.0f / (edge1 - edge0));
	const F t = v < 0.0f ? 0.0f : (v > 1.0f ? 1.0f : v);
	return t * t * (3.0f - 2.0f * t);
}

constexpr u8 signalByte(f32 c) {
	return static_cast<u8>(clamp(static_cast<i32>(c * 255.0f + 0.5f), 0, 255));
}

template<typename F>
constexpr F beamEdge(F contrast) {
	return smoothstep(0.01f, 0.05f, contrast);
}

template<typename F>
constexpr F beamLight(F luminance) {
	return smoothstep(0.015f, 0.060f, luminance);
}

} // namespace bmsx::CRTPipeline
