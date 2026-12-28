#pragma once

#include "common/primitives.h"
#include "render/backend/gx_gpu_render_rules.h"
#include <algorithm>

namespace bmsx {

struct GxGpuVramCopyRect {
	i32 left = 0;
	i32 top = 0;
	i32 right = 0;
	i32 bottom = 0;
};

// Both bands of a draw crossing the installed seam must stay on one
// attachment: a switch could publish the first band to the second.
inline bool gxGpuPhysicalDrawBounds(GxGpuVramCopyRect& out, const GxGpuVramCopyRect& draw, i32 rows) {
	const i32 band = draw.top & ~(rows - 1);
	const bool wrapped = draw.bottom > band + rows;
	out = {draw.left, wrapped ? 0 : draw.top - band, draw.right, wrapped ? rows : draw.bottom - band};
	return wrapped;
}

inline void includeGxGpuVramCopyRect(GxGpuVramCopyRect& target, const GxGpuVramCopyRect& source) {
	if (target.right <= target.left || target.bottom <= target.top) { target = source; return; }
	if (source.right <= source.left || source.bottom <= source.top) return;
	if (source.left < target.left) target.left = source.left;
	if (source.top < target.top) target.top = source.top;
	if (source.right > target.right) target.right = source.right;
	if (source.bottom > target.bottom) target.bottom = source.bottom;
}

inline bool gxGpuPhysicalVramRectContains(const GxGpuVramCopyRect& outer, const GxGpuVramCopyRect& inner) {
	return outer.left <= inner.left && outer.right >= inner.right
		&& outer.top <= inner.top && outer.bottom >= inner.bottom;
}

inline GxGpuVramCopyRect gxGpuPhysicalVramIntersection(const GxGpuVramCopyRect& a, const GxGpuVramCopyRect& b) {
	return {std::max(a.left, b.left), std::max(a.top, b.top),
		std::min(a.right, b.right), std::min(a.bottom, b.bottom)};
}

inline bool gxGpuPhysicalVramRectsOverlap(const GxGpuVramCopyRect& a, const GxGpuVramCopyRect& b) {
	return a.right > a.left && a.bottom > a.top && b.right > b.left && b.bottom > b.top
		&& a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

// Partition the area outside a contained cut without repeating corners.
template<class Visit>
void visitGxGpuVramMargins(const GxGpuVramCopyRect& bounds, const GxGpuVramCopyRect& cut, Visit visit) {
	if (bounds.top < cut.top) visit({bounds.left, bounds.top, bounds.right, cut.top});
	if (bounds.bottom > cut.bottom) visit({bounds.left, cut.bottom, bounds.right, bounds.bottom});
	if (bounds.left < cut.left) visit({bounds.left, cut.top, cut.left, cut.bottom});
	if (bounds.right > cut.right) visit({cut.right, cut.top, bounds.right, cut.bottom});
}

// Transfer rectangles wrap in X, through the guest Y gate and through the
// physical rows. Every participant must see exactly the same fragments.
template<class Visit>
void visitGxGpuVramRects(u32 x, u32 y, u32 width, u32 height, u32 yAddressWord, u32 physicalRows, Visit visit) {
	const u32 rowMask = physicalRows - 1u;
	u32 row = y & gxGpuVramYAddressMask(yAddressWord) & rowMask;
	while (height != 0u) {
		const u32 rows = gxGpuVramWrappedHeight(row, height, yAddressWord, rowMask);
		u32 column = x & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u), remaining = width;
		while (remaining != 0u) {
			const u32 columns = gxGpuVramWrappedWidth(column, remaining);
			visit(GxGpuVramCopyRect{static_cast<i32>(column), static_cast<i32>(row),
				static_cast<i32>(column + columns), static_cast<i32>(row + rows)});
			column = 0;
			remaining -= columns;
		}
		row = 0;
		height -= rows;
	}
}

} // namespace bmsx
