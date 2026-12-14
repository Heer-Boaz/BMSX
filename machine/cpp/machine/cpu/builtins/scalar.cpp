#include "machine/cpu/builtins/scalar.h"

#include "machine/cpu/cpu.h"
#include "machine/cpu/builtins/string_library.h"
#include "machine/cpu/values/value_arithmetic.h"
#include "machine/cpu/values/value_comparison.h"
#include "machine/cpu/values/value_length.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

constinit const std::array<ScalarBuiltin, BUILTIN_FUNCTION_COUNT> SCALAR_BUILTINS = [] {
	std::array<ScalarBuiltin, BUILTIN_FUNCTION_COUNT> row{};
	using Id = BuiltinFunctionId;
	row[size_t(Id::Type)] = [](CPU&, const BuiltinArgsView& args) {
		return valueString(TYPE_NAME_ADDRESSES[size_t(valueTag(args[0]))]);
	};
	row[size_t(Id::NumberType)] = [](CPU&, const BuiltinArgsView& args) {
		if (args.empty()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return valueIsNumber(args[0])
			? valueString(machineString(valueIsInteger(args[0]) ? MachineString::TypeInteger : MachineString::TypeFloat))
			: valueNil();
	};
	row[size_t(Id::ToInteger)] = [](CPU& cpu, const BuiltinArgsView& args) {
		if (args.empty()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		i32 integer;
		return libraryToInteger(args[0], cpu.stringPool(), integer) ? valueInteger(integer) : valueNil();
	};
	row[size_t(Id::ParseNumber)] = [](CPU& cpu, const BuiltinArgsView& args) {
		return valueIsString(args[0]) ? scanNumeral(cpu.stringPool().bytes(asStringId(args[0]))) : valueNil();
	};
	row[size_t(Id::RawEqual)] = [](CPU&, const BuiltinArgsView& args) {
		if (args.size() < 2) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return valueBool(valuesEqual(args[0], args[1]));
	};
	row[size_t(Id::RawLen)] = [](CPU& cpu, const BuiltinArgsView& args) {
		const auto length = measureValueLength(args[0], cpu.stringPool(), &cpu.gcHeap());
		if (!length) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return valueInteger(*length);
	};
	row[size_t(Id::AsString)] = [](CPU&, const BuiltinArgsView& args) {
		return valueIsString(args[0]) ? args[0] : valueNil();
	};
	row[size_t(Id::Abs)] = [](CPU& cpu, const BuiltinArgsView& args) {
		return valueUnaryMath<OpCode::ABS>(args[0], cpu.stringPool());
	};
	row[size_t(Id::Floor)] = [](CPU& cpu, const BuiltinArgsView& args) {
		return valueUnaryMath<OpCode::FLOOR>(args[0], cpu.stringPool());
	};
	row[size_t(Id::Ceil)] = [](CPU& cpu, const BuiltinArgsView& args) {
		return valueUnaryMath<OpCode::CEIL>(args[0], cpu.stringPool());
	};
	row[size_t(Id::Round)] = [](CPU& cpu, const BuiltinArgsView& args) {
		return valueUnaryMath<OpCode::ROUND>(args[0], cpu.stringPool());
	};
	return row;
}();

} // namespace bmsx
