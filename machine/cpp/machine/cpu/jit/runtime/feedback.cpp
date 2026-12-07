#include "machine/cpu/jit/runtime/field_feedback.h"

#include <algorithm>

#include "machine/cpu/cpu.h"
#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/exit_contract.h"

namespace bmsx {

bool NativeFieldProofFeedback::contradict(u32 word, ValueTag tag) {
	const auto sameWord = std::ranges::equal_range(m_sites, word, {}, &Site::word);
	const auto site = std::ranges::find(sameWord, tag, &Site::tag);
	if (site != sameWord.end()) return ++site->misses == RETIRE_AFTER;
	m_sites.insert(sameWord.end(), {word, tag, 1});
	return false;
}

void NativeFieldProofFeedback::forget(u32 first, u32 end) {
	const auto begin = std::ranges::lower_bound(m_sites, first, {}, &Site::word);
	const auto last = std::ranges::lower_bound(begin, m_sites.end(), end, {}, &Site::word);
	m_sites.erase(begin, last);
}

void NativeFieldProofFeedback::appendSnapshot(u32 firstPc, std::vector<NativeRejectedFieldProof>& rejected) const {
	for (const auto& site : m_sites)
		if (site.misses == RETIRE_AFTER) rejected.push_back({firstPc + site.word * INSTRUCTION_BYTES, site.tag});
}

} // namespace bmsx
