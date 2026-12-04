// Shared call/return datapaths, inlined by the interpreter and the native
// dispatcher without duplicating their semantic owner.

inline void CPU::executeClosure(CallFrame& frame, int destination, u32 operand, int flags) {
	const bool addressInRegister = (flags & CLOSURE_ADDRESS_REGISTER_FLAG) != 0;
	if (static_cast<size_t>(destination) >= frame.registers.size()
		|| (addressInRegister && operand >= frame.registers.size())) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const u32 functionAddress = addressInRegister
		? wordOperand(frame.registers.get(operand)) : operand * BLUA32_FUNCTION_ALIGNMENT;
	if (!readFunctionRecordOnBus(*m_activeExecutionImage, functionAddress, m_executionBusSignals)) {
		hardHalt();
		return;
	}
	const u32 closure = createClosure(frame);
	if (!closure) return;
	frame.registers.set(destination, valueClosure(closure));
	frame.extendTop(destination + 1);
}

inline bool CPU::executeCall(CallFrame& frame, int a, int supplied, int requested) {
	const int argCount = supplied < 0 ? std::max(frame.readWindow(FrameField::Top) - a - 1, 0) : supplied;
	if (static_cast<size_t>(a) >= frame.registers.size()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const auto result = CallResultPlacement::call(a, requested);
	const Value callee = frame.registers.get(a);
	if (valueIsClosure(callee)) {
		const u32 closure = asClosure(callee, m_heap);
		if (!closure) throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
		CallFrame* pushed = pushFrame(frame, closure, a + 1, argCount, result,
			frame.readControl(FrameField::Pc) - INSTRUCTION_BYTES);
		return pushed != nullptr;
	}
	if (valueIsBuiltinFunction(callee)) {
		// Closures reserve their shared argument window before entry. A
		// builtin borrows existing Thread slots without that placement.
		if (!frame.registers.containsRange(a + 1, argCount)
			&& !frame.thread->stack.containsRange(frame.stackBase() + a + 1, argCount))
			throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		if (runBuiltinFunction(asBuiltinFunctionId(callee), frame, result, {&frame, nullptr, a + 1, argCount}))
			finishConcatReturns();
		return false;
	}
	if (valueIsTable(callee)) return invokeCallableTable(frame, result, callee, {&frame, nullptr, a + 1, argCount}, -1, true);
	throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
}

inline bool CPU::executeReturn(CallFrame& frame, int a, int produced) {
	const int count = produced < 0 ? std::max(frame.readWindow(FrameField::Top) - a, 0) : produced;
	const auto admitResults = [&](int copied) {
		if (!frame.registers.containsRange(a, copied)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	};
	const u32 continuation = frame.readControl(FrameField::Protected);
	if (static_cast<i32>(continuation) >= 0) {
		const u32 flags = m_activeThread->protectedWord(continuation, ProtectedField::Flags);
		const auto kind = static_cast<ProtectedCallKind>(flags & PROTECTED_CALL_KIND_MASK);
		if (kind >= ProtectedCallKind::XPCallHandler) {
			const bool first = kind == ProtectedCallKind::XPCallHandler && count;
			admitResults(first ? 1 : 0);
			const Value value = first ? frame.registers.get(a) : valueNil();
			m_activeThread->leaveFrame();
			resumeFrameBank();
			finishUnwindMethod(continuation, kind, value);
			finishConcatReturns();
			return false;
		}
		const auto result = m_activeThread->protectedResult(continuation);
		if ((flags & PROTECTED_CALL_PARENT) != 0u && result.extendsTop()) {
			m_activeThread->leaveFrame();
			resumeFrameBank();
			finishImplicitProtectedHandler(continuation, true);
			finishConcatReturns();
			return false;
		}
		const int copied = std::clamp(result.selected(count + 1) - 1, 0, count);
		admitResults(copied);
		finishProtectedCall(continuation, {&frame, nullptr, a, count});
		m_activeThread->leaveFrame();
		resumeFrameBank(); finishConcatReturns();
		return false;
	}
	if (frame.hasControlFlag(FRAME_COMPLETION)) {
		admitResults(count);
		m_completionValues.reserveCapacity(count);
		m_completionValues.view().copyFrom(frame.registers, 0, a, count);
		m_completionValueCount = count;
		m_activeThread->leaveFrame();
		resumeFrameBank();
		return false;
	}
	const bool root = m_activeThread->frameDepth() == 1;
	const u32 resumer = root ? m_activeThread->resumer() : 0u;
	if (resumer != 0u) {
		Thread* thread = m_activeThread;
		const CallResultPlacement result{0, ThreadRecord::read(m_memory, resumer, ThreadField::ReturnCount)};
		const int copied = std::clamp(result.selected(count + 1) - 1, 0, count);
		admitResults(copied);
		thread->setStatus(ThreadStatus::Dead);
		returnToResumer({&frame, nullptr, a, copied}, true);
		thread->setStackTop(0);
		thread->leaveFrame(); finishConcatReturns();
		return false;
	}
	bool concat = false;
	if (root) {
		admitResults(count);
		m_completionValues.reserveCapacity(count);
		m_completionValues.view().copyFrom(frame.registers, 0, a, count);
		m_completionValueCount = count;
	} else {
		CallFrame& caller = *frame.previous;
		const auto result = CallResultPlacement::frame(frame.readWindow(FrameField::ReturnBase),
			frame.readWindow(FrameField::ReturnCount), frame.readControl(FrameField::Flags));
		concat = result.isConcat();
		admitResults(std::min(count, result.selected(count)));
		writeReturnValuesFromRegisters(caller, result, frame, a, count);
	}
	m_activeThread->leaveFrame();
	resumeFrameBank();
	if (concat) { finishConcatReturns(); return false; }
	return true;
}

inline void CPU::executeVararg(CallFrame& frame, int a, int requested) {
	const int available = frame.readWindow(FrameField::VarargCount);
	const auto placement = ValuePlacement::fit(available, requested < 0 ? available : requested);
	const int count = placement.count();
	if (count != 0) {
		ValueSpan& registers = ensureRegisterCapacity(frame, a + count - 1);
		registers.copyFrom(m_activeThread->stack, a, frame.readWindow(FrameField::VarargBase), placement.copied, placement.padded);
	}
	if (requested < 0) frame.setTop(a + count);
	else if (count != 0) frame.extendTop(a + count);
}
