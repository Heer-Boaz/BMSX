#pragma once

#include <bit>
#include <cstddef>
#include <cstdint>
#include "common/compiler.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/numeric.h"

namespace bmsx {

// A Value is one 64-bit word, tag << 32 | payload. In memory (table arrays and
// hash nodes, constant tables, stacks) it is the payload word followed by the
// tag word. The linker and both runtimes use this encoding.
using Value = uint64_t;
// The numbers are ROM wire values: constants and templates hold tagged Values.
enum class ValueTag : uint8_t {
	Nil = 0, False = 1, True = 2, Integer = 3, Float = 4, String = 5, Table = 6, Closure = 7, BuiltinFunction = 8, Thread = 9,
	Buffer = 10, // Library-owned bytes live across a real Lua call.
	KeyIndex = 11, // Opaque non-GC traversal position in a generic for's closing slot (LuaJIT LJ_KEYINDEX).
	// A function without captures, published in ROM: its payload is its function record. It is
	// a value, not an object (Lua's light C function, LUA_VLCF): no allocation and no GC, and
	// its identity is its record however often its expression is evaluated.
	RomFunction = 12,
	// A table published in ROM: its payload is its static table record. A value, not an
	// object: no allocation and no GC. Reads find its entries in place; every write faults.
	RomTable = 13,
};
// Closure, BuiltinFunction and RomFunction: a value that CALL runs.
inline constexpr bool valueTagIsFunction(ValueTag tag) {
	return tag == ValueTag::Closure || tag == ValueTag::BuiltinFunction || tag == ValueTag::RomFunction;
}
// Closure and RomFunction: a function with a BLua32 function record, which runs in a frame.
inline constexpr bool valueTagIsLuaFunction(ValueTag tag) { return tag == ValueTag::Closure || tag == ValueTag::RomFunction; }
inline constexpr uint32_t VALUE_BYTES = sizeof(Value);
inline constexpr unsigned VALUE_HEADER_SHIFT = 32;
inline constexpr std::ptrdiff_t VALUE_HEADER_BYTE_OFFSET = std::endian::native == std::endian::little ? 4 : 0;
inline constexpr std::ptrdiff_t VALUE_LOW_WORD_BYTE_OFFSET = std::endian::native == std::endian::little ? 0 : 4;
// The tag byte of a Value slot in memory (stack, table, upvalue, constant
// pool), for generated code that loads the tag alone.
inline constexpr std::ptrdiff_t VALUE_TAG_BYTE_OFFSET = VALUE_HEADER_BYTE_OFFSET + (std::endian::native == std::endian::little ? 0 : 3);
inline constexpr uint32_t valueHeader(Value value) { return static_cast<uint32_t>(value >> VALUE_HEADER_SHIFT); }
inline constexpr ValueTag valueTag(Value value) { return static_cast<ValueTag>(valueHeader(value)); }
inline constexpr uint32_t valuePayload(Value value) { return static_cast<uint32_t>(value); }
inline constexpr Value valueFromTag(ValueTag tag, uint32_t payload = 0) {
	return (static_cast<uint64_t>(tag) << VALUE_HEADER_SHIFT) | payload;
}

// A table operation normalizes its key before selecting the array or hash.
inline Value canonicalTableKey(Value value) {
	const ValueTag tag = valueTag(value);
	if (tag <= ValueTag::True) return valueFromTag(tag);
	if (tag != ValueTag::Float) return value;
	int32_t integer;
	if (luaFloatToInteger(valuePayload(value), integer)) return valueFromTag(ValueTag::Integer, static_cast<uint32_t>(integer));
	return value;
}
inline constexpr int TABLE_HASH_ROTATE = 14, TABLE_HASH_SHIFT = 13;
inline constexpr uint32_t TABLE_HASH_MULTIPLIER = 0x85ebca6bu;
// LuaJIT lj_tab.h:hashgcref for a 32-bit GC identity, not a host pointer.
inline constexpr uint32_t TABLE_REF_HASH_BIAS = 0u - 0x04c11db7u;
inline constexpr int TABLE_REF_ROT1 = 14, TABLE_REF_ROT12 = 19, TABLE_REF_ROT3 = 13;
inline constexpr bool tableKeyIsGcIdentity(ValueTag tag) {
	return tag == ValueTag::Table || tag == ValueTag::Closure || tag == ValueTag::Thread;
}
inline constexpr uint32_t hashTableIdentity(uint32_t word) {
	const uint32_t hi = word + TABLE_REF_HASH_BIAS;
	const uint32_t lo = (word ^ hi) - std::rotl(hi, TABLE_REF_ROT1);
	return (lo ^ std::rotl(hi, TABLE_REF_ROT12)) - std::rotl(lo, TABLE_REF_ROT3);
}
inline constexpr uint32_t hashCanonicalTableKey(Value value) {
	switch (valueTag(value)) {
		case ValueTag::Integer:
		case ValueTag::Float:
		case ValueTag::KeyIndex: {
			uint32_t bits = valuePayload(value);
			bits ^= std::rotl(bits, TABLE_HASH_ROTATE); bits *= TABLE_HASH_MULTIPLIER; bits ^= bits >> TABLE_HASH_SHIFT;
			return bits;
		}
		case ValueTag::Table: case ValueTag::Closure: case ValueTag::Buffer: case ValueTag::Thread: case ValueTag::RomFunction:
		case ValueTag::RomTable:
			return hashTableIdentity(valuePayload(value));
		case ValueTag::Nil: return 0x27d4eb2du;
		case ValueTag::False: return 0x85ebca6bu;
		case ValueTag::True: return 0x9e3779b9u;
		// Use the aligned interned record identity, not its byte address.
		case ValueTag::String: return valuePayload(value) >> BLUA32_STRING_RECORD_ALIGNMENT_SHIFT;
		case ValueTag::BuiltinFunction: return (valuePayload(value) + 1u) * 0x27d4eb2du;
		default: BMSX_UNREACHABLE();
	}
}

} // namespace bmsx
