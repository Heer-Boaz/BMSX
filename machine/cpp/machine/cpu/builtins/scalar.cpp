#include "machine/cpu/builtins/scalar.h"

#include "machine/cpu/cpu.h"
#include "machine/cpu/builtins/string_library.h"
#include "machine/cpu/values/value_arithmetic.h"
#include "machine/cpu/values/value_comparison.h"
#include "machine/cpu/values/value_length.h"
#include "spec/blua32/machine_strings.h"

#include <cmath>

namespace bmsx {

constinit const std::array<ScalarBuiltin, BUILTIN_FUNCTION_COUNT> SCALAR_BUILTINS = [] {
	std::array<ScalarBuiltin, BUILTIN_FUNCTION_COUNT> row{};
	using Id = BuiltinFunctionId;
	row[size_t(Id::Metafield)] = [](CPU& cpu, const BuiltinArgsView& args) {
		const Value key = args[0], target = args[1];
		if (args.size() < 2 || !valueIsString(key)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return valueIsTable(target) ? TableRecord(cpu.gcHeap(), valuePayload(target)).metatableField(asStringId(key)) : valueNil();
	};
	row[size_t(Id::SetMetatable)] = [](CPU& cpu, const BuiltinArgsView& args) {
		const Value target = args[0], metatable = args[1];
		if (valueTag(target) == ValueTag::RomTable) throw LuaExecutionError(LUA_FAULT_REASON_READ_ONLY_TABLE);
		if (args.size() < 2 || !valueIsTable(target) || (!valueIsTable(metatable) && !isNil(metatable)))
			throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		TableRecord table(cpu.gcHeap(), valuePayload(target));
		if (!isNil(table.metatableField(METATABLE_KEY))) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		table.setMetatableAddress(valueIsTable(metatable) ? valuePayload(metatable) : 0u);
		return target;
	};
	row[size_t(Id::GetMetatable)] = [](CPU& cpu, const BuiltinArgsView& args) {
		if (args.empty()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const Value target = args[0];
		const u32 mt = valueIsTable(target) ? TableRecord(cpu.gcHeap(), valuePayload(target)).metatableAddress() : 0;
		if (!mt) return valueNil();
		const Value protection = TableRecord(cpu.gcHeap(), mt).getStringKey(METATABLE_KEY);
		return isNil(protection) ? valueTable(mt) : protection;
	};
	row[size_t(Id::RawGet)] = [](CPU& cpu, const BuiltinArgsView& args) {
		if (args.size() < 2) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const Value target = args[0];
		if (valueTag(target) == ValueTag::RomTable) {
			const Value key = canonicalTableKey(args[1]);
			return isNil(key) || valueIsNaN(key) ? valueNil() : cpu.gcHeap().romTables.get(valuePayload(target), key);
		}
		if (!valueIsTable(target)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return TableRecord(cpu.gcHeap(), valuePayload(target)).get(args[1]);
	};
	row[size_t(Id::GetGlobal)] = [](CPU& cpu, const BuiltinArgsView& args) {
		if (!valueIsString(args[0])) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return cpu.getGlobalByKey(asStringId(args[0]));
	};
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
	row[size_t(Id::Sqrt)] = [](CPU& cpu, const BuiltinArgsView& args) {
		const Value v = args[0];
		return valueFloat(std::sqrt(numberAsFloat(valueIsNumber(v) ? v : checkMathNumber(v, cpu.stringPool()))));
	};
	row[size_t(Id::Fmod)] = [](CPU& cpu, const BuiltinArgsView& args) {
		const Value a = args[0], b = args[1];
		if (valueIsInteger(a) && valueIsInteger(b)) {
			const i32 d = asInteger(b);
			if (d == 0) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			return valueInteger(d == -1 ? 0 : asInteger(a) % d);
		}
		const float x = numberAsFloat(valueIsNumber(a) ? a : checkMathNumber(a, cpu.stringPool()));
		const float y = numberAsFloat(valueIsNumber(b) ? b : checkMathNumber(b, cpu.stringPool()));
		return valueFloat(std::fmod(x, y));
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
