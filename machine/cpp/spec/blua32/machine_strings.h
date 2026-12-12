#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>
#include "common/compiler.h"
#include "spec/blua32/cop0.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/opcode.h"
#include "spec/blua32/value.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx {

// The strings the machine itself names: metamethod and protocol keys, fault
// messages, Lua type names, coroutine messages and the empty string. They are
// ordinary system ROM String records in the system directory. The system link
// writes them directly after the image header, in this order, so both
// runtimes name them by address and never intern them.
enum class MachineString : uint32_t {
	IndexKey, NewIndexKey, LengthKey, CallKey, CloseKey, ConcatKey, EqualKey, LessKey, LessEqualKey,
	MetatableKey, ToStringKey, NameKey, ModeKey, PackCountKey,
	// Arithmetic events in OpCode order ADD..SHR, then the unary events.
	AddKey, SubKey, MulKey, DivKey, ModKey, IdivKey, PowKey, BandKey, BorKey, BxorKey, ShlKey, ShrKey, UnmKey, BnotKey,
	ErrorInErrorHandling,
	// One message per LUA_FAULT_REASON, in reason order.
	LuaFault,
	TypeNil = LuaFault + LUA_FAULT_REASON_READ_ONLY_TABLE + 1, TypeBoolean, TypeNumber, TypeString, TypeTable, TypeFunction, TypeThread, TypeUserdata,
	TypeInteger, TypeFloat,
	ResumeAcrossException, ResumeNonSuspended,
	Empty,
	Count,
};
inline constexpr size_t MACHINE_STRING_COUNT = static_cast<size_t>(MachineString::Count);

inline constexpr std::array<std::string_view, MACHINE_STRING_COUNT> MACHINE_STRING_TEXTS = {
	"__index", "__newindex", "__len", "__call", "__close", "__concat", "__eq", "__lt", "__le",
	"__metatable", "__tostring", "__name", "__mode", "n",
	"__add", "__sub", "__mul", "__div", "__mod", "__idiv", "__pow", "__band", "__bor", "__bxor", "__shl", "__shr", "__unm", "__bnot",
	"error in error handling",
	"Attempted to get length of an unsupported value.",
	"Attempted to call a non-function value.",
	"Attempted to index field on a non-table value.",
	"Attempted to assign to a non-table value.",
	"Table index is nil.",
	"Metatable index chain too long.",
	"Attempted to iterate a non-table value.",
	"xpcall error handler must be a function.",
	"<no error object>",
	"Out of memory.",
	"Invalid argument.",
	"invalid key to 'next'",
	"Table index is NaN.",
	"global already defined",
	"attempt to assign to const variable",
	"attempt to modify a read-only table",
	"nil", "boolean", "number", "string", "table", "function", "thread", "userdata",
	"integer", "float",
	"cannot resume coroutine across a hardware exception",
	"cannot resume non-suspended coroutine",
	"",
};

inline constexpr uint32_t alignMachineStringAddress(uint32_t address, uint32_t alignment) {
	return (address + alignment - 1u) & ~(alignment - 1u);
}
// Record i sits at the base plus align8(16 + length) of every record before it.
inline constexpr uint32_t MACHINE_STRINGS_ADDRESS =
	alignMachineStringAddress(SYSTEM_BLUA32_IMAGE_ADDRESS + BLUA32_IMAGE_HEADER_SIZE, BLUA32_STRING_RECORD_ALIGNMENT);
inline constexpr std::array<uint32_t, MACHINE_STRING_COUNT + 1> MACHINE_STRING_ADDRESSES = [] {
	std::array<uint32_t, MACHINE_STRING_COUNT + 1> addresses{};
	uint32_t address = MACHINE_STRINGS_ADDRESS;
	for (size_t index = 0; index < MACHINE_STRING_COUNT; ++index) {
		addresses[index] = address;
		address = alignMachineStringAddress(address + BLUA32_STRING_RECORD_HEADER_SIZE
			+ static_cast<uint32_t>(MACHINE_STRING_TEXTS[index].size()), BLUA32_STRING_RECORD_ALIGNMENT);
	}
	addresses[MACHINE_STRING_COUNT] = address;
	return addresses;
}();
inline constexpr uint32_t machineString(MachineString name) { return MACHINE_STRING_ADDRESSES[static_cast<size_t>(name)]; }
inline constexpr uint32_t MACHINE_STRINGS_END_ADDRESS = MACHINE_STRING_ADDRESSES[MACHINE_STRING_COUNT];
// The system function table follows the machine strings, so the BIOS export
// addresses the cart links against stay at one place.
inline constexpr uint32_t SYSTEM_BLUA32_FUNCTION_TABLE_ADDRESS =
	alignMachineStringAddress(MACHINE_STRINGS_END_ADDRESS, BLUA32_FUNCTION_ALIGNMENT);

inline constexpr uint32_t INDEX_KEY = machineString(MachineString::IndexKey);
inline constexpr uint32_t NEW_INDEX_KEY = machineString(MachineString::NewIndexKey);
inline constexpr uint32_t LENGTH_KEY = machineString(MachineString::LengthKey);
inline constexpr uint32_t CALL_KEY = machineString(MachineString::CallKey);
inline constexpr uint32_t CLOSE_KEY = machineString(MachineString::CloseKey);
inline constexpr uint32_t CONCAT_KEY = machineString(MachineString::ConcatKey);
inline constexpr uint32_t EQUAL_KEY = machineString(MachineString::EqualKey);
inline constexpr uint32_t LESS_KEY = machineString(MachineString::LessKey);
inline constexpr uint32_t LESS_EQUAL_KEY = machineString(MachineString::LessEqualKey);
inline constexpr uint32_t METATABLE_KEY = machineString(MachineString::MetatableKey);
inline constexpr uint32_t TO_STRING_KEY = machineString(MachineString::ToStringKey);
inline constexpr uint32_t NAME_KEY = machineString(MachineString::NameKey);
inline constexpr uint32_t MODE_KEY = machineString(MachineString::ModeKey);
inline constexpr uint32_t PACK_COUNT_KEY = machineString(MachineString::PackCountKey);
inline constexpr uint32_t ERROR_IN_ERROR_HANDLING_STRING = machineString(MachineString::ErrorInErrorHandling);
inline constexpr uint32_t EMPTY_STRING = machineString(MachineString::Empty);

// lua_Event of an arithmetic or bitwise operation (ltm.h TM_ADD..TM_BNOT).
inline constexpr uint32_t arithmeticEventKey(OpCode operation) {
	switch (operation) {
		case OpCode::UNM: return machineString(MachineString::UnmKey);
		case OpCode::BNOT: return machineString(MachineString::BnotKey);
		default: return MACHINE_STRING_ADDRESSES[static_cast<size_t>(MachineString::AddKey)
			+ (static_cast<size_t>(operation) - static_cast<size_t>(OpCode::ADD))];
	}
}

inline constexpr uint32_t luaFaultMessageString(uint32_t reason) {
	return MACHINE_STRING_ADDRESSES[static_cast<size_t>(MachineString::LuaFault) + reason];
}

// Lua 5.5 type(): Integer and Float are both "number", the KeyIndex cursor and
// library buffers are "userdata".
inline constexpr MachineString luaTypeName(ValueTag tag) {
	switch (tag) {
		case ValueTag::Nil: return MachineString::TypeNil;
		case ValueTag::False: case ValueTag::True: return MachineString::TypeBoolean;
		case ValueTag::Integer: case ValueTag::Float: return MachineString::TypeNumber;
		case ValueTag::String: return MachineString::TypeString;
		case ValueTag::Table: case ValueTag::RomTable: return MachineString::TypeTable;
		case ValueTag::Thread: return MachineString::TypeThread;
		case ValueTag::Buffer: case ValueTag::KeyIndex: return MachineString::TypeUserdata;
		case ValueTag::Closure: case ValueTag::BuiltinFunction: case ValueTag::RomFunction: return MachineString::TypeFunction;
		default: BMSX_UNREACHABLE();
	}
}

} // namespace bmsx
