#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>

namespace bmsx {

enum class BuiltinFunctionId : uint8_t {
#define BUILTIN(name, cycles) name,
#include "spec/blua32/builtin_list.inl"
#undef BUILTIN
};

inline constexpr std::array BUILTIN_CYCLES{
#define BUILTIN(name, cycles) uint8_t{cycles},
#include "spec/blua32/builtin_list.inl"
#undef BUILTIN
};
constexpr size_t BUILTIN_FUNCTION_COUNT = BUILTIN_CYCLES.size();

// System bank: coroutine.wrap's error entry follows the FFH_TAILCALL functions.
inline constexpr size_t FF_COROUTINE_WRAP_ERR = size_t(BuiltinFunctionId::ToString) - size_t(BuiltinFunctionId::Min) + 1;

struct LuaBootPrimitive {
	std::string_view name;
	BuiltinFunctionId id;
};

inline constexpr std::array<LuaBootPrimitive, BUILTIN_FUNCTION_COUNT> LUA_BOOT_PRIMITIVES{{
	{ "__bmsx_next", BuiltinFunctionId::Next },
	{ "__bmsx_type", BuiltinFunctionId::Type },
	{ "__bmsx_setmetatable", BuiltinFunctionId::SetMetatable },
	{ "__bmsx_getmetatable", BuiltinFunctionId::GetMetatable },
	{ "__bmsx_rawget", BuiltinFunctionId::RawGet },
	{ "__bmsx_rawset", BuiltinFunctionId::RawSet },
	{ "__bmsx_select", BuiltinFunctionId::Select },
	{ "__bmsx_string_byte", BuiltinFunctionId::StringByte },
	{ "__bmsx_string_char", BuiltinFunctionId::StringChar },
	{ "__bmsx_error", BuiltinFunctionId::Error },
	{ "__bmsx_pcall", BuiltinFunctionId::PCall },
	{ "__bmsx_xpcall", BuiltinFunctionId::XPCall },
	{ "__bmsx_coroutine_create", BuiltinFunctionId::CoroutineCreate },
	{ "__bmsx_coroutine_resume", BuiltinFunctionId::CoroutineResume },
	{ "__bmsx_coroutine_wrap_aux", BuiltinFunctionId::CoroutineWrapAux },
	{ "__bmsx_coroutine_yield", BuiltinFunctionId::CoroutineYield },
	{ "__bmsx_coroutine_status", BuiltinFunctionId::CoroutineStatus },
	{ "__bmsx_coroutine_running", BuiltinFunctionId::CoroutineRunning },
	{ "__bmsx_coroutine_close", BuiltinFunctionId::CoroutineClose },
	{ "__bmsx_coroutine_isyieldable", BuiltinFunctionId::CoroutineIsYieldable },
	{ "__bmsx_getglobal", BuiltinFunctionId::GetGlobal },
	{ "__bmsx_setglobal", BuiltinFunctionId::SetGlobal },
	{ "__bmsx_closure", BuiltinFunctionId::Closure },
	{ "__bmsx_frame_count", BuiltinFunctionId::FrameCount },
	{ "__bmsx_get_frame_register", BuiltinFunctionId::GetFrameRegister },
	{ "__bmsx_set_frame_register", BuiltinFunctionId::SetFrameRegister },
	{ "__bmsx_get_frame_upvalue", BuiltinFunctionId::GetFrameUpvalue },
	{ "__bmsx_set_frame_upvalue", BuiltinFunctionId::SetFrameUpvalue },
	{ "__bmsx_frame_header", BuiltinFunctionId::FrameHeader },
	{ "__bmsx_number_type", BuiltinFunctionId::NumberType },
	{ "__bmsx_tointeger", BuiltinFunctionId::ToInteger },
	{ "__bmsx_string_sub", BuiltinFunctionId::StringSub },
	{ "__bmsx_string_reverse", BuiltinFunctionId::StringReverse },
	{ "__bmsx_string_lower", BuiltinFunctionId::StringLower },
	{ "__bmsx_string_upper", BuiltinFunctionId::StringUpper },
	{ "__bmsx_table_copy", BuiltinFunctionId::TableCopy },
	{ "__bmsx_table_pack", BuiltinFunctionId::TablePack },
	{ "__bmsx_table_create", BuiltinFunctionId::TableCreate },
	{ "__bmsx_abs", BuiltinFunctionId::Abs },
	{ "__bmsx_floor", BuiltinFunctionId::Floor },
	{ "__bmsx_ceil", BuiltinFunctionId::Ceil },
	{ "__bmsx_round", BuiltinFunctionId::Round },
	{ "__bmsx_assert", BuiltinFunctionId::Assert },
	{ "__bmsx_sqrt", BuiltinFunctionId::Sqrt },
	{ "__bmsx_fmod", BuiltinFunctionId::Fmod },
	{ "__bmsx_modf", BuiltinFunctionId::Modf },
	{ "__bmsx_sin", BuiltinFunctionId::Sin },
	{ "__bmsx_cos", BuiltinFunctionId::Cos },
	{ "__bmsx_tan", BuiltinFunctionId::Tan },
	{ "__bmsx_asin", BuiltinFunctionId::Asin },
	{ "__bmsx_acos", BuiltinFunctionId::Acos },
	{ "__bmsx_atan", BuiltinFunctionId::Atan },
	{ "__bmsx_exp", BuiltinFunctionId::Exp },
	{ "__bmsx_frexp", BuiltinFunctionId::Frexp },
	{ "__bmsx_ldexp", BuiltinFunctionId::Ldexp },
	{ "__bmsx_log", BuiltinFunctionId::Log },
	{ "__bmsx_ipairs", BuiltinFunctionId::IPairs },
	{ "__bmsx_min", BuiltinFunctionId::Min },
	{ "__bmsx_max", BuiltinFunctionId::Max },
	{ "__bmsx_pairs", BuiltinFunctionId::Pairs },
	{ "__bmsx_ipairs_aux", BuiltinFunctionId::IPairsAux },
	{ "__bmsx_table_join", BuiltinFunctionId::TableJoin },
	{ "__bmsx_string_replacement", BuiltinFunctionId::StringReplacement },
	{ "__bmsx_string_from_bytes", BuiltinFunctionId::StringFromBytes },
	{ "__bmsx_checkstring", BuiltinFunctionId::CheckString },
	{ "__bmsx_randomdraw", BuiltinFunctionId::RandomDraw },
	{ "__bmsx_randomseed", BuiltinFunctionId::RandomSeed },
	{ "__bmsx_asstring", BuiltinFunctionId::AsString },
	{ "__bmsx_rawequal", BuiltinFunctionId::RawEqual },
	{ "__bmsx_rawlen", BuiltinFunctionId::RawLen },
	{ "__bmsx_tostring", BuiltinFunctionId::ToString },
	{ "__bmsx_presentation", BuiltinFunctionId::Presentation },
	{ "__bmsx_metafield", BuiltinFunctionId::Metafield },
	{ "__bmsx_tonumber", BuiltinFunctionId::ToNumber },
	{ "__bmsx_scalar_literal", BuiltinFunctionId::ScalarLiteral },
	{ "__bmsx_float_bits", BuiltinFunctionId::FloatBits },
	{ "__bmsx_float_from_bits", BuiltinFunctionId::FloatFromBits },
}};

} // namespace bmsx
