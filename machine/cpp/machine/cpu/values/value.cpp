#include "machine/cpu/values/value.h"
#include "machine/cpu/values/string_pool.h"
#include "machine/cpu/values/numeral.h"
#include "machine/cpu/errors.h"
#include "common/number_format.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {
std::string_view writeNumberText(char* out, Value number) {
	const char* end = valueIsInteger(number) ? writeInteger(out, asInteger(number)) : writeFloatBits(out, valuePayload(number));
	return {out, static_cast<size_t>(end - out)};
}

// lj_strfmt_number. Format directly into the scratch buffer used for
// interning; presentation and library string arguments have the same spelling.
StringId internNumber(Value number, StringPool& strings) {
	char text[MAX_NUMBER_TEXT_BYTES];
	return strings.intern(writeNumberText(text, number));
}

// lj_lib_checknum after the numeric fast path. Lua 5.5 unary math
// converts a string to a Float even when it spells an Integer.
Value checkMathNumber(Value operand, const StringPool& strings) {
	if (valueIsString(operand)) {
		const Value n = scanNumeral(strings.bytes(asStringId(operand)));
		if (valueIsInteger(n)) return valueFloat(static_cast<float>(asInteger(n)));
		if (valueIsFloat(n)) return n;
	}
	throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
}

std::string valueToString(Value value, const StringPool& strings) {
	switch (valueTag(value)) {
		case ValueTag::Integer: return formatInteger(asInteger(value));
		case ValueTag::Float: return formatFloatBits(valuePayload(value));
		case ValueTag::Nil: return "nil";
		case ValueTag::False: return "false";
		case ValueTag::True: return "true";
		case ValueTag::String: return strings.toString(asStringId(value));
		case ValueTag::Table: case ValueTag::RomTable: return "table";
		case ValueTag::Thread: return "thread";
		case ValueTag::Buffer: case ValueTag::KeyIndex: return "userdata";
		case ValueTag::Closure: case ValueTag::BuiltinFunction: case ValueTag::RomFunction: return "function";
		default: BMSX_UNREACHABLE();
	}
}
const char* valueTypeName(Value value) {
	switch (valueTag(value)) {
		case ValueTag::Nil: return "nil";
		case ValueTag::False: case ValueTag::True: return "boolean";
		case ValueTag::Integer: return "integer";
		case ValueTag::Float: return "float";
		case ValueTag::String: return "string";
		case ValueTag::Thread: return "thread";
		case ValueTag::Buffer: case ValueTag::KeyIndex: return "userdata";
		case ValueTag::Table: return "table";
		case ValueTag::Closure: return "closure";
		case ValueTag::BuiltinFunction: return "builtin_function";
		case ValueTag::RomFunction: return "rom_function";
		case ValueTag::RomTable: return "rom_table";
		default: BMSX_UNREACHABLE();
	}
}
const char* valueTypeNameForLua(Value value) {
	return MACHINE_STRING_TEXTS[static_cast<size_t>(luaTypeName(valueTag(value)))].data();
}
} // namespace bmsx
