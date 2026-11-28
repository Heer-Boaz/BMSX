#include "machine/cpu/cpu.h"


namespace bmsx {

u32 CPU::tableIndexAddress(Value base) const {
	if (valueIsTable(base)) return valuePayload(base);
	if (valueIsString(base)) {
		if (const u32 index = m_cop0Words[COP0_STRING_INDEX_TABLE]) return index;
	}
	throw LuaExecutionError(LUA_FAULT_REASON_INDEX_NON_TABLE);
}

void CPU::invokeImplicit(CallFrame& frame, CallResultPlacement placement, Value method, std::span<const Value> args) {
	if (valueIsClosure(method)) {
		const u32 closure = ClosureRecord::recordAddress(m_memory, valuePayload(method));
		if (!closure) throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
		pushDetachedFrame(resolveFunctionActivation(closure, 0u), closure, BuiltinArgsView(args.data(), args.size()), placement, m_currentInstructionPc);
		return;
	}
	if (valueTag(method) == ValueTag::CodeFunction) {
		pushDetachedFrame(resolveFunctionActivation(0u, valuePayload(method)), 0u, BuiltinArgsView(args.data(), args.size()), placement, m_currentInstructionPc);
		return;
	}
	if (valueIsBuiltinFunction(method)) {
		runBuiltinFunction(m_builtinFunctions[static_cast<size_t>(asBuiltinFunctionId(method))], frame, placement, {args.data(), args.size()});
	} else throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
}

bool CPU::finishTableRead(CallFrame& frame, int destination, Value base, Value key, TableLookupResult& result) {
	u32 carried = 0;
	while (result.status == TableLookupStatus::Forward) {
		carried += result.extraVisits;
		base = result.value;
		const u32 index = valueIsString(base) ? m_cop0Words[COP0_STRING_INDEX_TABLE] : 0u;
		if (index == 0u) {
			instructionBudgetRemaining -= static_cast<int>(carried) * TABLE_INDEX_VISIT_CYCLES;
			throw LuaExecutionError(LUA_FAULT_REASON_INDEX_NON_TABLE);
		}
		// A forwarded String uses its live installed index Table, but retains
		// its own Value as the receiver for a callable at this first visit.
		if (++carried == TABLE_INDEX_CHAIN_LIMIT) {
			instructionBudgetRemaining -= (TABLE_INDEX_CHAIN_LIMIT - 1) * TABLE_INDEX_VISIT_CYCLES;
			throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
		}
		instructionBudgetRemaining -= static_cast<int>(TableRecord(m_memory, index).resolveIndex(key, m_cop0Words[COP0_TABLE_LOOKUP_KEY],
			result, TABLE_INDEX_CHAIN_LIMIT - carried));
	}
	instructionBudgetRemaining -= static_cast<int>(carried + result.extraVisits) * TABLE_INDEX_VISIT_CYCLES;
	if (result.status == TableLookupStatus::ChainExhausted) throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	if (result.status == TableLookupStatus::Invoke) {
		const std::array args{result.extraVisits == 0u ? base : valueTable(result.receiver), key};
		invokeImplicit(frame, CallResultPlacement::single(destination), result.value, args);
		return true;
	}
	frame.registers.set(destination, result.value);
	frame.extendTop(destination + 1);
	return false;
}

bool CPU::loadTableIndex(CallFrame& frame, int destination, Value base, Value key) {
	TableLookupResult result;
	instructionBudgetRemaining -= static_cast<int>(TableRecord(m_memory, tableIndexAddress(base)).resolveIndex(key, m_cop0Words[COP0_TABLE_LOOKUP_KEY], result));
	return finishTableRead(frame, destination, base, key, result);
}

bool CPU::loadTableIntegerIndex(CallFrame& frame, int destination, Value base, int index) {
	TableLookupResult result;
	instructionBudgetRemaining -= static_cast<int>(TableRecord(m_memory, tableIndexAddress(base)).resolveIntegerIndex(index, m_cop0Words[COP0_TABLE_LOOKUP_KEY], result));
	return finishTableRead(frame, destination, base, valueInteger(index), result);
}

} // namespace bmsx
