#pragma once

#include "common/types.h"
#include "spec/gx/vram.h"
#include <array>
#include <bit>

namespace bmsx {

// A cell is 16x16 physical words. Each axis fits in one mask, including
// page/CLUT wrap and holes cut by a non-contiguous texture window.
struct GxGpuVramCells {
	static constexpr u32 kShift = 4;
	static constexpr u32 kCount = 64;
	static_assert(GX_GPU_VRAM_X_ADDRESS_PERIOD == kCount << kShift);
	static_assert(GX_GPU_VRAM_Y_ADDRESS_PERIOD == kCount << kShift);

	u64 columns, rows;

	static u64 span(u32 first, u32 end) {
		return (~u64{0} << first) & (~u64{0} >> (kCount - end));
	}

	// Draw bounds have already passed the command's Y gate. Fold only
	// physical aliases, not the extension setting of a later reader.
	static GxGpuVramCells rectangle(u32 left, u32 top, u32 right, u32 bottom, u32 rowMask) {
		const u64 columns = span(left >> kShift, ((right - 1u) >> kShift) + 1u);
		const u64 rows = span(top >> kShift, ((bottom - 1u) >> kShift) + 1u);
		return {columns, rowMask == GX_GPU_VRAM_Y_ADDRESS_PERIOD - 1u ? rows : static_cast<u32>(rows | (rows >> 32u))};
	}
};

// Drawing-cache allocations are 64-aligned. Each cell belongs to exactly
// one backing surface and can be copied in full, including untouched words.
class GxGpuDirtyRegions {
public:
	bool empty() const { return m_active == 0; }

	void clear() {
		for (; m_active; m_active &= m_active - 1u)
			m_rows[std::countr_zero(m_active)] = 0;
	}

	void mark(GxGpuVramCells cells) {
		m_active |= cells.rows;
		for (u64 rows = cells.rows; rows; rows &= rows - 1u)
			m_rows[std::countr_zero(rows)] |= cells.columns;
	}

	bool overlaps(GxGpuVramCells cells) const {
		for (u64 rows = m_active & cells.rows; rows; rows &= rows - 1u)
			if (m_rows[std::countr_zero(rows)] & cells.columns) return true;
		return false;
	}

	// Intersect the actual cell sets before forming horizontal runs and
	// merging vertically. On eviction the entire dirty set is required.
	template <typename Copy>
	void consume(const GxGpuDirtyRegions* demand, const Copy& copy) {
		const auto columns = [&](u32 row) {
			return demand ? m_rows[row] & demand->m_rows[row] : m_rows[row];
		};
		for (u64 rows = demand ? m_active & demand->m_active : m_active; rows; rows &= rows - 1u) {
			const u32 row = std::countr_zero(rows);
			for (u64 bits = columns(row); bits;) {
				const u32 start = std::countr_zero(bits);
				const u32 end = start + std::countr_one(bits >> start);
				const u64 run = GxGpuVramCells::span(start, end);
				u32 next = row;
				do {
					m_rows[next] &= ~run;
					if (!m_rows[next]) m_active &= ~(u64{1} << next);
					++next;
				} while (next < m_rows.size() && (columns(next) & run) == run);
				constexpr u32 shift = GxGpuVramCells::kShift;
				copy(start << shift, row << shift, end << shift, next << shift);
				bits &= ~run;
			}
		}
	}

private:
	std::array<u64, GxGpuVramCells::kCount> m_rows{};
	u64 m_active = 0;
};

} // namespace bmsx
