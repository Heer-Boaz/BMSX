#include "machine/cpu/cpu.h"

#include "machine/common/numeric.h"
#include "machine/cpu/numeral.h"

namespace bmsx {

// These primitive cores do not allocate, write guest RAM or execute guest
// code. The ordinary CALL owner handles argument errors and cycle charges.
bool CPU::executeBuiltinLeaf(BuiltinFunctionId id, BuiltinArgsView args, Value& result) noexcept {
	switch (id) {
	case BuiltinFunctionId::RawGet: {
		const Value target = args[0];
		if (!valueIsTable(target) || args.size() < 2) return false;
		result = TableRecord(m_heap, valuePayload(target)).get(args[1]);
		return true;
	}
	case BuiltinFunctionId::ToInteger: {
		if (args.empty()) return false;
		const Value v = args[0];
		i32 integer;
		result = valueToInteger(valueIsString(v) ? scanNumeral(m_stringPool.bytes(asStringId(v))) : v, integer)
			? valueInteger(integer) : valueNil();
		return true;
	}
	case BuiltinFunctionId::GetMetatable: {
		if (args.empty()) return false;
		const Value target = args[0];
		const u32 metatable = valueIsTable(target) ? TableRecord(m_heap, valuePayload(target)).metatableAddress() : 0;
		if (!metatable) { result = valueNil(); return true; }
		result = TableRecord(m_heap, metatable).getStringKey(m_heap.metatableKey);
		if (isNil(result)) result = valueTable(metatable);
		return true;
	}
	case BuiltinFunctionId::StringByte: {
		const Value sourceValue = args[0];
		if (!valueIsString(sourceValue)) return false;
		int position = 1;
		if (args.size() > 1) {
			const Value positionValue = args[1];
			if (!isNil(positionValue)) {
				u32 word;
				if (!valueToWord(positionValue, word)) return false;
				position = static_cast<i32>(word);
			}
		}
		const StringId sourceId = asStringId(sourceValue);
		result = position < 1 || position > m_stringPool.byteLength(sourceId) ? valueNil()
			: valueInteger(static_cast<i32>(m_stringPool.byteAt(sourceId, static_cast<size_t>(position - 1))));
		return true;
	}
	default:
		return false;
	}
}

} // namespace bmsx
