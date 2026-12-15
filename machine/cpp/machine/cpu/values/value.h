#pragma once

#include <cstdint>
#include <string>
#include "common/float32.h"
#include "common/primitives.h"
#include "spec/blua32/builtin.h"
#include "spec/blua32/numeric.h"
#include "spec/blua32/value.h"

namespace bmsx {
using StringId = u32;
class StringPool;
class GcHeap;
struct Thread;

inline constexpr Value valueNil() { return valueFromTag(ValueTag::Nil); }
// Slot storage clears to nil with zero bytes during stack growth.
static_assert(valueNil() == 0);
inline constexpr Value valueBool(bool value) { return valueFromTag(value ? ValueTag::True : ValueTag::False); }
inline constexpr Value valueInteger(int32_t value) { return valueFromTag(ValueTag::Integer, static_cast<uint32_t>(value)); }
inline constexpr Value valueFloatBits(uint32_t bits) { return valueFromTag(ValueTag::Float, bits); }
// New arithmetic result, not a raw load/copy. NaNs canonicalize per operation.
inline Value valueFloat(float value) { return valueFloatBits(luaFloatResultBits(value)); }
inline constexpr Value valueString(StringId id) { return valueFromTag(ValueTag::String, id); }
inline constexpr Value valueTable(uint32_t address) { return valueFromTag(ValueTag::Table, address); }
inline constexpr Value valueClosure(uint32_t reference) { return valueFromTag(ValueTag::Closure, reference); }
inline constexpr Value valueRomFunction(uint32_t record) { return valueFromTag(ValueTag::RomFunction, record); }
inline constexpr Value valueThread(uint32_t reference) { return valueFromTag(ValueTag::Thread, reference); }
inline constexpr Value valueBuiltinFunction(BuiltinFunctionId id) {
	return valueFromTag(ValueTag::BuiltinFunction, static_cast<uint32_t>(id));
}
inline constexpr bool valueTagHasGcEdge(ValueTag tag) {
	return tag >= ValueTag::String && tag <= ValueTag::Buffer && tag != ValueTag::BuiltinFunction;
}
inline constexpr bool valueIsInteger(Value value) { return valueTag(value) == ValueTag::Integer; }
inline constexpr bool valueIsFloat(Value value) { return valueTag(value) == ValueTag::Float; }
inline constexpr bool valueIsNaN(Value value) {
	return valueIsFloat(value) && (valuePayload(value) & 0x7fffffffu) > 0x7f800000u;
}
inline constexpr bool valueIsNumber(Value value) { return valueIsInteger(value) || valueIsFloat(value); }
// Both operands are Numbers: one test of the adjacent Integer/Float tags.
static_assert(static_cast<uint32_t>(ValueTag::Float) == static_cast<uint32_t>(ValueTag::Integer) + 1u);
inline constexpr bool valuesAreNumbers(Value a, Value b) {
	constexpr uint32_t integer = static_cast<uint32_t>(ValueTag::Integer);
	return ((static_cast<uint32_t>(valueTag(a)) - integer) | (static_cast<uint32_t>(valueTag(b)) - integer)) <= 1u;
}
inline constexpr bool isNil(Value value) { return valueTag(value) == ValueTag::Nil; }
inline constexpr bool isTruthy(Value value) { return valueTag(value) != ValueTag::Nil && valueTag(value) != ValueTag::False; }
inline constexpr bool valueIsString(Value value) { return valueTag(value) == ValueTag::String; }
inline constexpr bool isConcatOperand(Value value) {
	return valueTag(value) >= ValueTag::Integer && valueTag(value) <= ValueTag::String;
}
inline constexpr bool valueIsTable(Value value) { return valueTag(value) == ValueTag::Table; }
inline constexpr bool valueIsClosure(Value value) { return valueTag(value) == ValueTag::Closure; }
inline constexpr bool valueIsThread(Value value) { return valueTag(value) == ValueTag::Thread; }
inline constexpr bool valueIsBuiltinFunction(Value value) { return valueTag(value) == ValueTag::BuiltinFunction; }
inline constexpr bool valueIsBool(Value value) { return valueTag(value) == ValueTag::False || valueTag(value) == ValueTag::True; }
inline constexpr bool valueToBool(Value value) { return valueTag(value) == ValueTag::True; }
inline constexpr int32_t asInteger(Value value) { return static_cast<int32_t>(valuePayload(value)); }
inline float asFloat(Value value) { return f32BitsToNumber(valuePayload(value)); }
inline constexpr StringId asStringId(Value value) { return valuePayload(value); }
inline constexpr BuiltinFunctionId asBuiltinFunctionId(Value value) { return static_cast<BuiltinFunctionId>(valuePayload(value)); }
// Number admission belongs to the instruction; mixed arithmetic converts its
// Integer operand before computing, not after a wider intermediate result.
inline float numberAsFloat(Value value) { return valueIsInteger(value) ? static_cast<float>(asInteger(value)) : asFloat(value); }
inline bool valueToWord(Value value, uint32_t& word) {
	if (valueIsInteger(value)) { word = valuePayload(value); return true; }
	return valueIsFloat(value) && luaFloatToWord(valuePayload(value), word);
}
inline bool valueToInteger(Value value, int32_t& integer) {
	if (valueIsInteger(value)) { integer = asInteger(value); return true; }
	return valueIsFloat(value) && luaFloatToInteger(valuePayload(value), integer);
}
inline NumericOrder compareNumbers(Value left, Value right) {
	if (valueIsInteger(left)) {
		if (!valueIsInteger(right)) return luaCompareIntegerFloat(asInteger(left), asFloat(right));
		return asInteger(left) < asInteger(right) ? NumericOrder::Less : asInteger(left) > asInteger(right) ? NumericOrder::Greater : NumericOrder::Equal;
	}
	if (valueIsInteger(right)) {
		const auto order = luaCompareIntegerFloat(asInteger(right), asFloat(left));
		return order == NumericOrder::Unordered ? order : static_cast<NumericOrder>(-static_cast<int>(order));
	}
	const float a = asFloat(left), b = asFloat(right);
	return a < b ? NumericOrder::Less : a > b ? NumericOrder::Greater : a == b ? NumericOrder::Equal : NumericOrder::Unordered;
}
inline bool valuesEqual(Value left, Value right) {
	if (valueIsNumber(left) && valueIsNumber(right)) return compareNumbers(left, right) == NumericOrder::Equal;
	const auto tag = valueTag(left);
	return tag <= ValueTag::True ? tag == valueTag(right) : left == right;
}
struct ValueEq {
	bool operator()(Value left, Value right) const { return canonicalTableKey(left) == canonicalTableKey(right); }
};
uint32_t asThread(Value value, const GcHeap& heap);

// The caller owns MAX_NUMBER_TEXT_BYTES writable bytes.
std::string_view writeNumberText(char* out, Value number);
StringId internNumber(Value number, StringPool& strings);
Value checkMathNumber(Value operand, const StringPool& strings);
std::string valueToString(Value value, const StringPool& strings);
const char* valueTypeName(Value value);
const char* valueTypeNameForLua(Value value);
} // namespace bmsx
