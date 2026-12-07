#pragma once

#include <algorithm>
#include <memory>
#include <unordered_map>
#include <vector>

#include "machine/cpu/jit/runtime/code_cache.h"
#include "machine/cpu/jit/runtime/field_feedback.h"

namespace bmsx {

class NativeBlock;
struct PreparedCode;

struct NativeSourceFootprint {
	std::vector<u32> words;
	void finish() {
		std::ranges::sort(words);
		words.erase(std::ranges::unique(words).begin(), words.end());
	}
	bool intersects(u32 first, u32 end) const {
		const auto at = std::ranges::lower_bound(words, first);
		return at != words.end() && *at < end;
	}
};

struct NativeCodeSource {
	PreparedCode* code;
	NativeSourceFootprint footprint;
};

// Intrusive membership is installed and withdrawn on the owning CPU. Source
// dependencies need not own an entry (in particular, a side trace does not).
struct NativeRegionSource {
	NativeCodeRegion* region;
	PreparedCode* code;
	NativeSourceFootprint footprint;
	NativeRegionSource* next = nullptr;
	NativeRegionSource** previous = nullptr;
};

struct NativeFunctionEntry {
	std::unique_ptr<NativeBlock> block;
	void* address = nullptr;
	u8 scalarDispatch = 0;
};

// One function owns its published entry cells. Retirement clears a cell,
// but does not invalidate pointers in suspended return continuations.
class NativeFunctionCode {
public:
	~NativeFunctionCode();
	NativeBlock* entry(u32 word) const;
	void* const* cell(u32 word) const;
	void publish(PreparedCode&, u32 word, std::unique_ptr<NativeBlock>);
	void withdraw(PreparedCode&, u32 word);
	void retire(u32 first, u32 end, NativeRetirement);
	NativeFieldProofFeedback fieldProofFeedback;
	NativeRegionSource* users = nullptr;
private:
	std::unordered_map<u32, NativeFunctionEntry> m_entries;
};

} // namespace bmsx
