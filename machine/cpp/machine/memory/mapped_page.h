#pragma once

#include <cstddef>
#include <memory>

#include "common/primitives.h"

namespace bmsx {

constexpr u32 MAPPED_PAGE_BYTE_SHIFT = 10u;
constexpr u32 MAPPED_PAGE_BYTE_SIZE = 1u << MAPPED_PAGE_BYTE_SHIFT;
constexpr u32 MAPPED_PAGE_BYTE_MASK = MAPPED_PAGE_BYTE_SIZE - 1u;

// A page's word while rewind history tracks it and nothing has written it.
// The first physical write clears it (dlmalloc.c does so for the allocator's own words).
constexpr u32 MAPPED_WATCH_HISTORY_CLEAN = 1u << 8u;

// Rewind history's view of RAM writes: one word per page.
class MappedPageWriteWatches {
public:
	explicit MappedPageWriteWatches(size_t byteLength)
		: m_pageCount((byteLength + MAPPED_PAGE_BYTE_SIZE - 1u) >> MAPPED_PAGE_BYTE_SHIFT)
		, m_groups(std::make_unique<u32[]>(m_pageCount)) {}

	u32* groupData() { return m_groups.get(); }
	const u32* groupData() const { return m_groups.get(); }

	bool historyPageDirty(size_t firstPage, size_t endPage) const;
	void armHistoryWrites();
	void disarmHistoryWrites();
	void consumeHistoryWrites(size_t offset, size_t byteLength) {
		if (byteLength == 0) return;
		const size_t lastPage = (offset + byteLength - 1u) >> MAPPED_PAGE_BYTE_SHIFT;
		for (size_t page = offset >> MAPPED_PAGE_BYTE_SHIFT; page <= lastPage; ++page) m_groups[page] = 0u;
	}
	// The low bit enables tracking. A new epoch re-arms register windows.
	u32 historyEpoch() const { return m_historyEpoch; }
	bool historyWritesArmed() const { return (m_historyEpoch & 1u) != 0u; }

private:
	size_t m_pageCount;
	std::unique_ptr<u32[]> m_groups;
	u32 m_historyEpoch = 0;
};

} // namespace bmsx
