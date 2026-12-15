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

void CPU::executeDeferredComparison(CallFrame& frame, OpCode op, bool expected, const Value (&operands)[2]) {
	const auto [left, right] = operands;
	const u8 bit = op == OpCode::EQ ? MM_EQUAL : 0;
	const StringId key = op == OpCode::EQ ? EQUAL_KEY : op == OpCode::LT ? LESS_KEY : LESS_EQUAL_KEY;
	Value method = valueIsTable(left) ? TableRecord(m_heap, valuePayload(left)).metatableField(key, bit) : valueNil();
	if (isNil(method) && left != right && valueIsTable(right))
		method = TableRecord(m_heap, valuePayload(right)).metatableField(key, bit);
	if (!isNil(method)) {
		if (invokeImplicit(frame, CallResultPlacement::predicate(expected), method, operands)) finishConcatReturns();
		return;
	}
	if (op != OpCode::EQ) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (expected) skipNextInstruction(frame);
}

// lvm.c luaT_trybinTM with lstrlib.c arith: a String that reads as a numeral
// is an arithmetic operand, never a bitwise one. Otherwise the first
// operand's event metamethod, then the second's (lj_meta_arith). A unary
// event passes its operand twice. True when control moved to a call.
bool CPU::executeArithmetic(CallFrame& frame, OpCode operation, int destination, Value left, Value right) {
	if ((operation >= OpCode::ADD && operation <= OpCode::POW) || operation == OpCode::UNM) {
		const Value l = valueIsString(left) ? scanNumeral(m_stringPool.bytes(asStringId(left))) : left;
		const Value r = valueIsString(right) ? scanNumeral(m_stringPool.bytes(asStringId(right))) : right;
		if (valuesAreNumbers(l, r)) {
			frame.registers.set(destination, valueArithmetic(operation, l, r));
			return false;
		}
	} else if (valuesAreNumbers(left, right)) {
		frame.registers.set(destination, valueArithmetic(operation, left, right));
		return false;
	}
	const StringId key = arithmeticEventKey(operation);
	Value method = valueIsTable(left) ? TableRecord(m_heap, valuePayload(left)).metatableField(key) : valueNil();
	if (isNil(method) && valueIsTable(right)) method = TableRecord(m_heap, valuePayload(right)).metatableField(key);
	if (isNil(method)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const std::array args{left, right};
	if (invokeImplicit(frame, CallResultPlacement::single(destination), method, args)) finishConcatReturns();
	return true;
}
