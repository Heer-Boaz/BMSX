inline void CPU::beginStringComparison(CallFrame& frame, StringId a, StringId b, bool inclusive, bool expected) {
	const int an = m_stringPool.byteLength(a), bn = m_stringPool.byteLength(b);
	m_stringComparison = {a, b, 0, static_cast<u32>(std::min(an, bn)), 0, !expected,
		(inclusive ? an <= bn : an < bn) != expected};
	if (instructionBudgetRemaining > 0) advanceStringComparison(frame);
}

inline void CPU::advanceStringComparison(CallFrame& frame) {
	auto& scan = m_stringComparison;
	const u32 n = std::min(scan.remaining, static_cast<u32>(instructionBudgetRemaining));
	if (scan.order == 0) {
		const int delta = m_stringPool.compareBytes(scan.left, scan.right, scan.offset, n);
		scan.order = (delta > 0) - (delta < 0);
	}
	scan.offset += n;
	scan.remaining -= n;
	instructionBudgetRemaining -= static_cast<int>(n);
	if (scan.remaining != 0) return;
	const bool skip = scan.order == 0 ? scan.skipTie : (scan.order < 0) == scan.skipLess;
	scan = {};
	if (skip) skipNextInstruction(frame);
}

void CPU::finishPredicate(CallFrame& caller, CallResultPlacement result, bool truth) {
	if (result.skipsFor(truth)) {
		// A method may have switched cartridges, yielded or rewritten the
		// successor. Decode the live instruction in its caller's bank.
		resumeFrameBank(caller);
		skipNextInstruction(caller);
	}
}

void CPU::executeDeferredComparison(CallFrame& frame, OpCode op, bool expected, const Value (&operands)[2]) {
	const auto [left, right] = operands;
	if (op != OpCode::EQ && valueIsString(left) && valueIsString(right)) {
		beginStringComparison(frame, asStringId(left), asStringId(right), op == OpCode::LE, expected);
		return;
	}
	const StringId key = op == OpCode::EQ ? m_heap.equalKey : op == OpCode::LT ? m_heap.lessKey : m_heap.lessEqualKey;
	Value method = valueIsTable(left) ? TableRecord(m_heap, valuePayload(left)).metatableField(key) : valueNil();
	if (isNil(method) && left != right && valueIsTable(right))
		method = TableRecord(m_heap, valuePayload(right)).metatableField(key);
	if (!isNil(method)) {
		invokeImplicit(frame, CallResultPlacement::predicate(expected), method, operands);
		return;
	}
	if (op != OpCode::EQ) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (expected) skipNextInstruction(frame);
}
