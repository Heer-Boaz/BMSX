#pragma once

#include "spec/blua32/bytecode.h"

#include <array>

namespace bmsx {

extern const std::array<const char*, OPCODE_COUNT> OPCODE_NAMES;
extern const std::array<const char*, BC_COUNT> BC_NAMES;
extern const std::array<const char*, OPCODE_COUNT> OPCODE_CATEGORY;

} // namespace bmsx
