void CPU::finishOperatorResult(CallFrame& caller, CallResultPlacement result, Value first) {
	if (!result.isPredicate()) {
		const int slot = result.concatFirst() + result.concatUnread();
		caller.registers.set(slot, first);
		caller.extendTop(slot + 1);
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
	const StringId key = op == OpCode::EQ ? m_heap.equalKey : op == OpCode::LT ? m_heap.lessKey : m_heap.lessEqualKey;
	Value method = valueIsTable(left) ? TableRecord(m_heap, valuePayload(left)).metatableField(key) : valueNil();
	if (isNil(method) && left != right && valueIsTable(right))
		method = TableRecord(m_heap, valuePayload(right)).metatableField(key);
	if (!isNil(method)) {
		if (invokeImplicit(frame, CallResultPlacement::predicate(expected), method, operands)) finishConcatReturns();
		return;
	}
	if (op != OpCode::EQ) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (expected) skipNextInstruction(frame);
}
