#include "render/backend/gles2/gx_gpu_draw_targets.h"
#include <span>

namespace bmsx {

void GxGpuDrawTargets::Transfer::append(u32 x, u32 y, u32 width, u32 height, u32 u, u32 v) {
	const u16 x0 = static_cast<u16>(x), x1 = static_cast<u16>(x + width);
	const u16 y0 = static_cast<u16>(y), y1 = static_cast<u16>(y + height);
	const u16 u0 = static_cast<u16>(u), u1 = static_cast<u16>(u + width);
	const u16 v0 = static_cast<u16>(v), v1 = static_cast<u16>(v + height);
	auto* out = vertices.data() + vertexCount;
	out[0] = {x0, y0, u0, v0};
	out[1] = {x1, y0, u1, v0};
	out[2] = {x0, y1, u0, v1};
	out[3] = out[2];
	out[4] = out[1];
	out[5] = {x1, y1, u1, v1};
	vertexCount += 6;
}

// One source view is latched for this transfer. Split its physical writes
// before emitting vertices, so each framebuffer receives a single draw and
// no pixel or quad is replayed through another owner's scissor.
template<class Emit>
void GxGpuDrawTargets::prepareTransfer(Transfer& transfer, u32 x, u32 y, u32 width,
	u32 rows, u32 tail, u32 yAddressWord, Emit emit) {
	transfer.vertexCount = 0;
	transfer.drawCount = 0;
	// Up to two horizontal and two vertical spans, plus a partial final row.
	std::array<GxGpuVramCopyRect, 6> pieces;
	size_t count = 0;
	const auto collect = [&](const GxGpuVramCopyRect& bounds) {
		markWritten(bounds);
		pieces[count++] = bounds;
	};
	visitGxGpuVramRects(x, y, width, rows, yAddressWord, m_base->height, collect);
	if (tail != 0u) visitGxGpuVramRects(x, y + rows, tail, 1u, yAddressWord, m_base->height, collect);

	const auto appendBase = [&](const auto& self, const GxGpuVramCopyRect& bounds, size_t index) -> void {
		while (index < m_entries.size()) {
			const auto& entry = m_entries[index++];
			if (!entry.valid || !gxGpuPhysicalVramRectsOverlap(bounds, entry.bounds)) continue;
			const auto cut = gxGpuPhysicalVramIntersection(bounds, entry.bounds);
			if (bounds.top < cut.top)
				self(self, {bounds.left, bounds.top, bounds.right, cut.top}, index);
			if (bounds.bottom > cut.bottom)
				self(self, {bounds.left, cut.bottom, bounds.right, bounds.bottom}, index);
			if (bounds.left < cut.left)
				self(self, {bounds.left, cut.top, cut.left, cut.bottom}, index);
			if (bounds.right > cut.right)
				self(self, {cut.right, cut.top, bounds.right, cut.bottom}, index);
			return;
		}
		emit(bounds);
	};

	const auto area = std::span{pieces}.first(count);
	for (const auto& bounds : area) {
		if (enabled()) appendBase(appendBase, bounds, 0);
		else emit(bounds);
	}
	if (transfer.vertexCount != 0)
		transfer.draws[transfer.drawCount++] = {m_baseFramebuffer, 0, 0, 0, transfer.vertexCount};
	if (!enabled()) return;
	for (auto& entry : m_entries) {
		if (!entry.valid) continue;
		const GLint first = transfer.vertexCount;
		for (const auto& bounds : area) {
			if (!gxGpuPhysicalVramRectsOverlap(entry.bounds, bounds)) continue;
			const auto damage = gxGpuPhysicalVramIntersection(entry.bounds, bounds);
			entry.dirty.mark(damage.left, damage.top, damage.right, damage.bottom);
			emit(damage);
		}
		if (transfer.vertexCount != first)
			transfer.draws[transfer.drawCount++] = {entry.framebuffer, entry.bounds.left, entry.bounds.top,
				first, transfer.vertexCount - first};
	}
}

void GxGpuDrawTargets::prepareUpload(Transfer& transfer, u32 sourceOffset, u32 x, u32 y,
	u32 width, u32 rows, u32 tail, u32 yAddressWord) {
	constexpr u32 xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u;
	const u32 yMask = gxGpuVramYAddressMask(yAddressWord) & (m_base->height - 1u);
	prepareTransfer(transfer, x, y, width, rows, tail, yAddressWord, [&](const GxGpuVramCopyRect& rect) {
		const u32 start = sourceOffset + ((rect.top - y) & yMask) * width + ((rect.left - x) & xMask);
		const u32 height = rect.bottom - rect.top;
		// A full-pitch payload has the same source span on every row.
		const u32 runHeight = width == GX_GPU_VRAM_X_ADDRESS_PERIOD ? height : 1u;
		for (u32 row = 0; row < height; row += runHeight) {
			u32 pixel = start + row * width;
			u32 targetX = rect.left, remaining = rect.right - rect.left;
			while (remaining != 0u) {
				const u32 sourceX = pixel & xMask;
				const u32 columns = gxGpuVramWrappedWidth(sourceX, remaining);
				transfer.append(targetX, rect.top + row, columns, runHeight, sourceX,
					pixel / GX_GPU_VRAM_X_ADDRESS_PERIOD);
				remaining -= columns;
				pixel += columns;
				targetX += columns;
			}
		}
	});
}

void GxGpuDrawTargets::prepareCopy(Transfer& transfer, u32 sourceX, u32 sourceY, u32 x, u32 y,
	u32 width, u32 height, u32 yAddressWord) {
	constexpr u32 xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u;
	const u32 yMask = gxGpuVramYAddressMask(yAddressWord) & (m_base->height - 1u);
	prepareTransfer(transfer, x, y, width, height, 0u, yAddressWord, [&](const GxGpuVramCopyRect& rect) {
		const u32 u = (sourceX + rect.left - x) & xMask;
		const u32 v = (sourceY + rect.top - y) & yMask;
		visitGxGpuVramRects(u, v, rect.right - rect.left, rect.bottom - rect.top,
			yAddressWord, m_base->height, [&](const GxGpuVramCopyRect& source) {
				transfer.append(rect.left + ((source.left - u) & xMask), rect.top + ((source.top - v) & yMask),
					source.right - source.left, source.bottom - source.top, source.left, source.top);
			});
	});
}

} // namespace bmsx
