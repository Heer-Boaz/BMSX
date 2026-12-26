#pragma once

#include "common/primitives.h"
#include "common/rect.h"

namespace bmsx {

class VideoOutput {
public:
	VideoOutput(i32 width, i32 height, i32 presentationScale)
		: visibleViewportBounds{0.0f, 0.0f, static_cast<f32>(width), static_cast<f32>(height), 0.0f}
		, presentationScale(presentationScale) {}
	virtual ~VideoOutput() = default;
	// Half-open visible bounds in the full presentation target's logical pixels.
	RectBounds visibleViewportBounds;
	// Presentation target pixels per scanout pixel on each axis while the CRT draws;
	// without the CRT the target has the scanout size. At two the CRT shapes the inside
	// of a source pixel: a scanline's beam and gap, a blur towards the nearer neighbour.
	const i32 presentationScale;
	virtual void setDisplaySize(i32 width, i32 height, i32 viewportWidth, i32 viewportHeight) = 0;
};

} // namespace bmsx
