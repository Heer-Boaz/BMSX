#include "machine/memory/history_pages.h"

namespace bmsx {

bool HistoryPageWrites::historyPageDirty(size_t firstPage, size_t endPage) const {
	for (size_t page = firstPage; page < endPage; ++page)
		if (m_pages[page] == 0u) return true;
	return false;
}

void HistoryPageWrites::armHistoryWrites() {
	for (size_t page = 0; page < m_pageCount; ++page) m_pages[page] = HISTORY_PAGE_CLEAN;
	m_historyEpoch = (m_historyEpoch + 2u) | 1u;
}

void HistoryPageWrites::disarmHistoryWrites() {
	for (size_t page = 0; page < m_pageCount; ++page) m_pages[page] = 0u;
	m_historyEpoch &= ~1u;
}

} // namespace bmsx
