#include "machine/cpu/cpu.h"

#include "machine/common/numeric.h"
#include "machine/cpu/string_library.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

// These primitive cores do not allocate, write guest RAM or execute guest
// code. The ordinary CALL owner handles argument errors and cycle charges.
bool CPU::executeBuiltinLeaf(BuiltinFunctionId id, BuiltinArgsView args, Value& result) noexcept {
	switch (id) {
	case BuiltinFunctionId::RawGet: {
		const Value target = args[0];
		if (args.size() < 2) return false;
		if (valueTag(target) == ValueTag::RomTable) {
			const Value key = canonicalTableKey(args[1]);
			result = isNil(key) || valueIsNaN(key) ? valueNil() : m_heap.romTables.get(valuePayload(target), key);
			return true;
		}
		if (!valueIsTable(target)) return false;
		result = TableRecord(m_heap, valuePayload(target)).get(args[1]);
		return true;
	}
	case BuiltinFunctionId::ToInteger: {
		if (args.empty()) return false;
		const Value v = args[0];
		i32 integer;
		result = libraryToInteger(v, m_stringPool, integer)
			? valueInteger(integer) : valueNil();
		return true;
	}
	case BuiltinFunctionId::GetMetatable: {
		if (args.empty()) return false;
		const Value target = args[0];
		const u32 metatable = valueIsTable(target) ? TableRecord(m_heap, valuePayload(target)).metatableAddress() : 0;
		if (!metatable) { result = valueNil(); return true; }
		result = TableRecord(m_heap, metatable).getStringKey(METATABLE_KEY);
		if (isNil(result)) result = valueTable(metatable);
		return true;
	}
	default:
		return false;
	}
}

} // namespace bmsx
