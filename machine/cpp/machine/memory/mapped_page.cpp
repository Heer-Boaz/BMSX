#include "machine/memory/mapped_page.h"

namespace bmsx {

bool MappedPageWriteWatches::historyPageDirty(size_t firstPage, size_t endPage) const {
	for (size_t page = firstPage; page < endPage; ++page)
		if (m_groups[page] == 0u) return true;
	return false;
}

void MappedPageWriteWatches::armHistoryWrites() {
	for (size_t page = 0; page < m_pageCount; ++page) m_groups[page] = MAPPED_WATCH_HISTORY_CLEAN;
	m_historyEpoch = (m_historyEpoch + 2u) | 1u;
}

void MappedPageWriteWatches::disarmHistoryWrites() {
	for (size_t page = 0; page < m_pageCount; ++page) m_groups[page] = 0u;
	m_historyEpoch &= ~1u;
}

} // namespace bmsx
