#pragma once

#include "common/primitives.h"
#include "machine/cpu/value.h"

namespace bmsx {

enum class Blua32DebugValueKind : u32 { Constant = 0, Scalar = 1, Boolean = 2, Pair = 3, Unsigned = 4, UnsignedConstant = 5 };
struct Blua32DebugValueLocation {
	Blua32DebugValueKind kind;
	u32 tag = 0, word = 0, registerIndex = 0, tagRegisterIndex = 0;
	bool zeroIsNil = false;
	bool operator==(const Blua32DebugValueLocation&) const = default;
};
struct Blua32DebugValueRange {
	u32 start, end;
	Blua32DebugValueLocation location;
};
using Blua32DebugValueRanges = std::shared_ptr<const std::vector<Blua32DebugValueRange>>;

} // namespace bmsx
