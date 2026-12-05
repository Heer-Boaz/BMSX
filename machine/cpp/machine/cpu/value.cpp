#include "machine/cpu/value.h"
#include "machine/cpu/string_pool.h"
#include "common/number_format.h"

namespace bmsx {
std::string_view writeNumberText(char* out, Value number) {
	const char* end = valueIsInteger(number) ? writeInteger(out, asInteger(number)) : writeFloatBits(out, valuePayload(number));
	return {out, static_cast<size_t>(end - out)};
}

std::string valueToString(Value value, const StringPool& strings) {
	switch (valueTag(value)) {
		case ValueTag::Integer: return formatInteger(asInteger(value));
		case ValueTag::Float: return formatFloatBits(valuePayload(value));
		case ValueTag::Nil: return "nil";
		case ValueTag::False: return "false";
		case ValueTag::True: return "true";
		case ValueTag::String: return strings.toString(asStringId(value));
		case ValueTag::Table: return "table";
		case ValueTag::Thread: return "thread";
		case ValueTag::Buffer: case ValueTag::KeyIndex: return "userdata";
		case ValueTag::Closure: case ValueTag::BuiltinFunction: return "function";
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
		default: BMSX_UNREACHABLE();
	}
}
const char* valueTypeNameForLua(Value value) {
	switch (valueTag(value)) {
		case ValueTag::Integer: case ValueTag::Float: return "number";
		case ValueTag::Closure: case ValueTag::BuiltinFunction: return "function";
		default: return valueTypeName(value);
	}
}
} // namespace bmsx
