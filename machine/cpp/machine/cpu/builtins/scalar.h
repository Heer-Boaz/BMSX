#pragma once

#include "spec/blua32/builtin.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

inline constexpr auto TYPE_NAME_ADDRESSES = [] {
	std::array<uint32_t, static_cast<size_t>(ValueTag::RomTable) + 1> names{};
	for (size_t i = 0; i < names.size(); ++i)
		names[i] = machineString(luaTypeName(static_cast<ValueTag>(i)));
	return names;
}();

// LuaJIT fff_restv: a single value, no allocation, stack growth or
// control transfer. Such functions can run with BASE and PC still live.
class CPU;
class BuiltinArgsView;
using ScalarBuiltin = Value (*)(CPU&, const BuiltinArgsView&);
extern const std::array<ScalarBuiltin, BUILTIN_FUNCTION_COUNT> SCALAR_BUILTINS;

} // namespace bmsx
