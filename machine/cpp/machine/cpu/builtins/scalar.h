#pragma once

#include "spec/blua32/builtin.h"
#include "spec/blua32/value.h"

namespace bmsx {

// LuaJIT fff_restv: a single value, no allocation, stack growth or
// control transfer. Such functions can run with BASE and PC still live.
class CPU;
class BuiltinArgsView;
using ScalarBuiltin = Value (*)(CPU&, const BuiltinArgsView&);
extern const std::array<ScalarBuiltin, BUILTIN_FUNCTION_COUNT> SCALAR_BUILTINS;

} // namespace bmsx
