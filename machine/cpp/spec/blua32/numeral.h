#pragma once

#include <string_view>
#include "spec/blua32/value.h"

namespace bmsx {
Value scanNumeral(std::string_view text, unsigned radix = 0);
} // namespace bmsx
