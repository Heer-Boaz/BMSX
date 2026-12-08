#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>

namespace bmsx {

enum class BuiltinFunctionId : uint8_t {
	// Returning native leaves are a dense prefix, before allocating and
	// observing services.
	GetMetatable = 0,
	StringByte = 1,
	ToInteger = 2,
	Next = 3,
	RawGet = 4,
	RawSet = 5,
	Select = 6,
	Type = 7,
	StringChar = 8,
	Error = 9,
	PCall = 10,
	XPCall = 11,
	SetStringIndex = 12,
	CoroutineCreate = 13,
	CoroutineResume = 14,
	CoroutineYield = 15,
	CoroutineStatus = 16,
	CoroutineRunning = 17,
	CoroutineClose = 18,
	CoroutineIsYieldable = 19,
	GetGlobal = 20,
	SetGlobal = 21,
	FrameCount = 22,
	GetFrameRegister = 23,
	SetFrameRegister = 24,
	GetFrameUpvalue = 25,
	SetFrameUpvalue = 26,
	FrameHeader = 27,
	NumberType = 28,
	SetMetatable = 29,
	StringSub = 30,
	TableCopy = 31,
	StringFromBytes = 32,
	CheckString = 33,
	RandomDraw = 34,
	RandomSeed = 35,
	AsString = 36,
	RawEqual = 37,
	Presentation = 38,
	ScalarLiteral = 39,
	ParseNumber = 40,
	TablePack = 41,
	Metafield = 42,
	TableJoin = 43,
	StringReplacement = 44,
	TableCreate = 45,
	StringFind = 46,
	StringMatch = 47,
	StringSearch = 48,
	StringFormat = 49,
};

constexpr size_t BUILTIN_FUNCTION_COUNT = 50u;

inline constexpr std::array<uint16_t, BUILTIN_FUNCTION_COUNT> BUILTIN_CYCLES{{
	52, 39, 48, 66, 66, 67, 75, 118,
	100, 48, 44, 44, 48, 160, 64, 64,
	48, 48, 64, 48, 48, 48, 48, 48,
	48, 48, 48, 48, 48, 32, 111, 255,
	128, 48, 48, 96, 48, 48, 64, 64,
	128, 128, 48, 255, 128, 160, 120, 290,
	185, 330,
}};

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
	{ "__bmsx_set_string_index", BuiltinFunctionId::SetStringIndex },
	{ "__bmsx_coroutine_create", BuiltinFunctionId::CoroutineCreate },
	{ "__bmsx_coroutine_resume", BuiltinFunctionId::CoroutineResume },
	{ "__bmsx_coroutine_yield", BuiltinFunctionId::CoroutineYield },
	{ "__bmsx_coroutine_status", BuiltinFunctionId::CoroutineStatus },
	{ "__bmsx_coroutine_running", BuiltinFunctionId::CoroutineRunning },
	{ "__bmsx_coroutine_close", BuiltinFunctionId::CoroutineClose },
	{ "__bmsx_coroutine_isyieldable", BuiltinFunctionId::CoroutineIsYieldable },
	{ "__bmsx_getglobal", BuiltinFunctionId::GetGlobal },
	{ "__bmsx_setglobal", BuiltinFunctionId::SetGlobal },
	{ "__bmsx_frame_count", BuiltinFunctionId::FrameCount },
	{ "__bmsx_get_frame_register", BuiltinFunctionId::GetFrameRegister },
	{ "__bmsx_set_frame_register", BuiltinFunctionId::SetFrameRegister },
	{ "__bmsx_get_frame_upvalue", BuiltinFunctionId::GetFrameUpvalue },
	{ "__bmsx_set_frame_upvalue", BuiltinFunctionId::SetFrameUpvalue },
	{ "__bmsx_frame_header", BuiltinFunctionId::FrameHeader },
	{ "__bmsx_number_type", BuiltinFunctionId::NumberType },
	{ "__bmsx_tointeger", BuiltinFunctionId::ToInteger },
	{ "__bmsx_string_sub", BuiltinFunctionId::StringSub },
	{ "__bmsx_table_copy", BuiltinFunctionId::TableCopy },
	{ "__bmsx_table_pack", BuiltinFunctionId::TablePack },
	{ "__bmsx_table_create", BuiltinFunctionId::TableCreate },
	{ "__bmsx_table_join", BuiltinFunctionId::TableJoin },
	{ "__bmsx_string_replacement", BuiltinFunctionId::StringReplacement },
	{ "__bmsx_string_from_bytes", BuiltinFunctionId::StringFromBytes },
	{ "__bmsx_checkstring", BuiltinFunctionId::CheckString },
	{ "__bmsx_randomdraw", BuiltinFunctionId::RandomDraw },
	{ "__bmsx_randomseed", BuiltinFunctionId::RandomSeed },
	{ "__bmsx_asstring", BuiltinFunctionId::AsString },
	{ "__bmsx_rawequal", BuiltinFunctionId::RawEqual },
	{ "__bmsx_presentation", BuiltinFunctionId::Presentation },
	{ "__bmsx_metafield", BuiltinFunctionId::Metafield },
	{ "__bmsx_parsenumber", BuiltinFunctionId::ParseNumber },
	{ "__bmsx_scalar_literal", BuiltinFunctionId::ScalarLiteral },
	{ "__bmsx_string_find", BuiltinFunctionId::StringFind },
	{ "__bmsx_string_match", BuiltinFunctionId::StringMatch },
	{ "__bmsx_string_search", BuiltinFunctionId::StringSearch },
	{ "__bmsx_string_format", BuiltinFunctionId::StringFormat },
}};

} // namespace bmsx
