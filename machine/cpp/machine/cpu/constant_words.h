#pragma once

#include <cstddef>

#include "common/primitives.h"

namespace bmsx {

// The decoded constant bank holds operand words only. A literal's type is a
// compile-time fact of its ROM record, not state of the bank.
struct ConstantWords {
	const u32* words = nullptr;
	size_t size = 0;
	u32 operator[](size_t index) const { return words[index]; }
	static constexpr size_t wordsOffset() { return offsetof(ConstantWords, words); }
	static constexpr size_t sizeOffset() { return offsetof(ConstantWords, size); }
};

} // namespace bmsx
