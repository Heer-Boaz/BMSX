void CPU::finishOperatorResult(CallFrame& caller, CallResultPlacement result, Value first) {
	if (!result.isPredicate()) {
		const int slot = result.concatFirst() + result.concatUnread();
		caller.registers.set(slot, first);
		m_returnedConcat = result;
		return;
	}
	if (result.skipsFor(isTruthy(first))) {
		// A method may have switched cartridges, yielded or rewritten the
		// successor. Decode the live instruction in its caller's bank.
		resumeFrameBank(caller);
		skipNextInstruction(caller);
	}
}

// lj_meta_comp / lj_meta_equal: 0 or 1 decides the branch here;
// a Lua call consumes the predicate at its continuation instead.
u32 CPU::executeDeferredComparison(CPU& cpu, const Value& left, const Value& right, u8 bc) {
	const OpCode op = BC_OPERATION[bc];
	const bool expected = bcComparisonExpected(bc);
	if (op == OpCode::EQ) {
		// ARM also arrives here for mixed numeric/non-numeric equality.
		if (!valueIsTable(left) || !valueIsTable(right)) return !expected;
	} else if (valueIsString(left) && valueIsString(right)) {
		const int order = cpu.m_stringPool.compare(asStringId(left), asStringId(right));
		return (op == OpCode::LT ? order < 0 : order <= 0) == expected;
	}
	const u8 bit = op == OpCode::EQ ? MM_EQUAL : 0;
	const StringId key = op == OpCode::EQ ? EQUAL_KEY : op == OpCode::LT ? LESS_KEY : LESS_EQUAL_KEY;
	Value method = valueIsTable(left) ? TableRecord(cpu.m_heap, valuePayload(left)).metatableField(key, bit) : valueNil();
	if (isNil(method) && left != right && valueIsTable(right))
		method = TableRecord(cpu.m_heap, valuePayload(right)).metatableField(key, bit);
	if (!isNil(method)) {
		const Value operands[]{left, right};
		if (cpu.invokeImplicit(CallResultPlacement::predicate(expected), method, operands)) cpu.finishConcatReturns();
		return DEFERRED_COMPARISON;
	}
	if (op != OpCode::EQ) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return !expected;
}

// lvm.c luaT_trybinTM with lstrlib.c arith: a String that reads as a numeral
// is an arithmetic operand, never a bitwise one. Otherwise the first
// operand's event metamethod, then the second's (lj_meta_arith). A unary
// event passes its operand twice. True when control moved to a call.
bool CPU::executeArithmetic(CPU& cpu, ValueSpan& registers, const Value& left, const Value& right, u32 word) {
	const OpCode operation = BC_OPERATION[instructionOp(word)];
	const int destination = instructionA(word);
	if ((operation >= OpCode::ADD && operation <= OpCode::POW) || operation == OpCode::UNM) {
		const Value l = valueIsString(left) ? scanNumeral(cpu.m_stringPool.bytes(asStringId(left))) : left;
		const Value r = valueIsString(right) ? scanNumeral(cpu.m_stringPool.bytes(asStringId(right))) : right;
		if (valuesAreNumbers(l, r)) {
			registers.set(destination, valueArithmetic(operation, l, r));
			return false;
		}
	} else if (valuesAreNumbers(left, right)) {
		registers.set(destination, valueArithmetic(operation, left, right));
		return false;
	}
	const StringId key = arithmeticEventKey(operation);
	Value method = valueIsTable(left) ? TableRecord(cpu.m_heap, valuePayload(left)).metatableField(key) : valueNil();
	if (isNil(method) && valueIsTable(right)) method = TableRecord(cpu.m_heap, valuePayload(right)).metatableField(key);
	if (isNil(method)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const std::array args{left, right};
	if (cpu.invokeImplicit(CallResultPlacement::single(destination), method, args)) cpu.finishConcatReturns();
	return true;
}
