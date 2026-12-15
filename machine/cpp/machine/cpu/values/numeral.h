#pragma once

#include <string_view>
#include "machine/cpu/values/value.h"

namespace bmsx {
Value scanNumeral(std::string_view text, unsigned radix = 0);
} // namespace bmsx
