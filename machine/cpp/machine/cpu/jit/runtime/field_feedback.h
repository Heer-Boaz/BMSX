#pragma once

#include <vector>

#include "machine/cpu/jit/compilation_input.h"

namespace bmsx {

// Keep only contradicted result types, independently of recorded layouts
// and the executable regions which consume this profile.
class NativeFieldProofFeedback {
public:
	bool contradict(u32 word, ValueTag tag);
	void forget(u32 first, u32 end);
	void appendSnapshot(u32 firstPc, std::vector<NativeRejectedFieldProof>& rejected) const;

private:
	struct Site {
		u32 word;
		ValueTag tag;
		u8 misses;
	};
	static constexpr u8 RETIRE_AFTER = 3;
	std::vector<Site> m_sites;
};

} // namespace bmsx
