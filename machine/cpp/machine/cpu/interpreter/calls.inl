inline void CPU::executeClosure(CallFrame& frame, int destination, u32 functionAddress) {
	if (!readFunctionRecordOnBus(*m_activeExecutionImage, functionAddress)) {
		hardHalt();
		return;
	}
	// A published record without captures is its own value: every evaluation of the
	// expression gives the same function (Lua 5.5 leaves closure identity open).
	if (m_functionRecordLatch.romBacked && m_functionRecordLatch.upvalueCount == 0u) {
		frame.registers.set(destination, valueRomFunction(m_functionRecordLatch.address));
		return;
	}
	const u32 closure = createClosure(frame);
	if (!closure) return;
	frame.registers.set(destination, valueClosure(closure));
}

inline bool CPU::executeCall(CallFrame& frame, int a, int supplied, int requested) {
	const int argCount = supplied < 0 ? std::max(frame.top() - a - 1, 0) : supplied;
	const auto result = CallResultPlacement::call(a, requested);
	const Value callee = frame.registers.get(a);
	if (valueTagIsLuaFunction(valueTag(callee))) {
		CallFrame* pushed = pushFrame(frame, callee, a + 1, argCount);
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

// The interpreter's Lua-to-Lua call and return, as LuaJIT's BC_CALL with
// BC_IFUNCF and BC_RET (vm_arm.dasc). BC_CALL checks the callee's tag, stores
// the caller's PC in the frame slot and continues at LFUNC->pc; BC_IFUNCF
// checks maxstack and nils the missing parameters; BC_RET tests the link's
// type bits, copies the results and takes the caller's base from the CALL
// word's A. None of them calls the runtime or stores L->base: BASE, PC and
// KBASE live in registers. BC_IFUNCV moves the formals above the arguments;
// BC_RETV2 follows that distance back to the link. As there, a function of
// the latched domain whose window fits stays inside the loop, without
// publishing a frontier, and return null for everything else (the general
// executeCall/executeReturn, LuaJIT's vmeta_call, vm_growstack and
// vm_return). Departures, each a BMSX requirement:
//  - the callee's code is found through its function record (a guest record
//    cannot hold a host pointer): a RomFunction is its record, a closure names
//    it; a function of another execution domain or a closure with a latched
//    RAM prototype leaves the path;
//  - the running window is also stored in the thread's view and record
//    (base, top), because helpers, the collector and the debugger read the
//    record at any publish, where LuaJIT stores L->base before each C call;
//  - a frame slot must not be an open capture (CPU::pushFrame), so the
//    highest open capture is compared;
//  - the left frame slot becomes the plain function again: a register holds
//    a value, never link bits.
// `function` is a plain Closure or RomFunction Value.
BMSX_ALWAYS_INLINE PreparedCode* CPU::activeRomCode(Value function) {
	const u32 word = valuePayload(function);
	u32 prototype = word;
	if (valueTag(function) == ValueTag::RomFunction) {
		if (romFunctionDomain(word) != m_activeExecutionDomainId) [[unlikely]] return nullptr;
	} else {
		// One compare for both: the latched domain's bits, and no latched prototype.
		const u32 binding = m_memory.readRamRecordByte(word + CLOSURE_BINDING_FLAGS) & (CLOSURE_BINDING_DOMAIN_MASK | CLOSURE_LATCHED_PROTOTYPE);
		if (binding != ClosureRecord::domainBits(m_activeExecutionDomainId)) [[unlikely]] return nullptr;
		prototype = m_memory.readRamRecordWord(word + CLOSURE_PROTOTYPE_ADDRESS);
	}
	const auto& functions = m_activeExecutionImage->romFunctions;
	return functions.prepared[functions.closureVersion(prototype)].get();
}

// `resume` is the caller's word after the CALL. The entered code is the running view's.
BMSX_ALWAYS_INLINE bool CPU::enterLuaCall(Thread& thread, Value* base, u32 a, u32 word, u32 resume) {
	const Value function = base[a];
	if (!valueTagIsLuaFunction(valueTag(function))) [[unlikely]] return false;
	PreparedCode* const code = activeRomCode(function);
	if (!code) [[unlikely]] return false;
	const u32 b = instructionB(word);
	const u32 supplied = b != 0u ? b - 1u : static_cast<u32>(std::max(thread.multres() - static_cast<i32>(a) - 1, 0));
	Value* const args = base + a + 1u;
	const u32 argumentBase = static_cast<u32>(args - thread.stack.slots());
	const u32 distance = (code->entry.flags & BLUA32_FUNCTION_VARARG) != 0u ? supplied + 1u : 0u;
	const u32 calleeBase = argumentBase + distance;
	if (calleeBase + code->capacity > thread.stackCapacity || (thread.hasOpenCaptures() && thread.openSlotTop() >= argumentBase)) [[unlikely]] return false;
	args[-1] = frameSlotValue(function, a, resume);
	Value* const window = args + distance;
	const u32 parameters = code->entry.numParams;
	if (distance != 0u) [[unlikely]] {
		window[-1] = frameVarargSlotValue(function, distance);
		for (u32 index = 0; index < std::min(supplied, parameters); ++index) {
			window[index] = args[index];
			args[index] = valueNil();
		}
	}
	for (u32 index = supplied; index < parameters; ++index) window[index] = valueNil();
	thread.enterAdmittedWindow(calleeBase, code->capacity, code);
	return true;
}

// Returns the caller's word index to continue at (never 0: a CALL precedes
// it), or 0. The caller's code is the running view's.
BMSX_ALWAYS_INLINE u32 CPU::leaveLuaCall(Thread& thread, Value* base, size_t capacity, u32 a, u32 d) {
	Value* slot = base - 1;
	Value link = *slot;
	if ((valueHeader(link) & FRAME_TYPE_MASK) != 0u) [[unlikely]] {
		slot -= frameVarargDistance(link);
		link = *slot;
		if ((valueHeader(link) & FRAME_TYPE_MASK) != 0u) return 0u;
	}
	const u32 receiver = frameLinkRegister(link);
	Value* const callerWindow = slot - receiver;
	PreparedCode* const code = activeRomCode(frameSlotFunction(callerWindow[-1]));
	if (!code) [[unlikely]] return 0u;
	const u32 resume = frameLinkIndex(link);
	const u32 call = code->words[resume - 1u];
	const u32 callerBase = static_cast<u32>(callerWindow - thread.stack.slots());
	if (instructionOp(call) == dispatchByte(DispatchOp::Refresh) || instructionA(call) != receiver) [[unlikely]] return 0u;
	const u32 c = instructionC(call);
	if (d == 2u && c == 2u) {
		// LuaJIT BC_RET1: the one result replaces the link itself.
		if (a >= capacity || receiver >= code->capacity) [[unlikely]] return 0u;
		if (slot != base - 1) base[-1] = frameSlotFunction(link);
		*slot = base[a];
	} else {
		const u32 count = d != 0u ? d - 1u : static_cast<u32>(std::max(thread.multres() - static_cast<i32>(a), 0));
		const u32 placed = c != 0u ? c - 1u : count;
		const u32 copied = std::min(count, placed);
		if (a + copied > capacity || receiver + placed > code->capacity) [[unlikely]] return 0u;
		// Results replace the real link. Unlink only slots they leave behind.
		if (slot != base - 1) base[-1] = frameSlotFunction(link);
		if (placed == 0u) *slot = frameSlotFunction(link);
		for (u32 index = 0; index < copied; ++index) slot[index] = base[a + index];
		for (u32 index = copied; index < placed; ++index) slot[index] = valueNil();
		if (c == 0u) thread.setAdmittedMultres(static_cast<i32>(receiver + placed));
	}
	thread.enterAdmittedWindow(callerBase, code->capacity, code);
	return resume;
}

// LuaJIT's BC_RET reads the caller's CALL at PC-4 for the result base (RA)
// and the wanted count (`ldr INS, [PC, #-4]`, vm_arm.dasc): a frame entered
// by a CALL stores no receiver. The dispatch copy keeps a word's operands
// and only replaces its op byte.
inline CallResultPlacement CPU::callReceiver(CallFrame& caller, PreparedCode& code, u32 resume) {
	const u32 index = resume - 1u;
	u32 word = code.words[index];
	if (instructionOp(word) == dispatchByte(DispatchOp::Refresh)) [[unlikely]] word = refreshCallWord(caller, code, index);
	return {static_cast<i32>(instructionA(word)), instructionC(word)};
}

// LuaJIT's BC_RET (vm_arm.dasc) reads the frame link once, takes the
// ordinary Lua-to-Lua return inline (copy results, restore BASE) and leaves
// for vmeta/C frames on the frame-type bits (`ands CARG1, PC, #FRAME_TYPE;
// bne ->BC_RETV1_Z`). Same shape here: one link read; a thread's first frame,
// protected and detached activations leave this path on its type.
inline bool CPU::executeReturn(CallFrame& frame, int a, int produced) {
	const int count = produced < 0 ? std::max(frame.top() - a, 0) : produced;
	const Value* const linkSlot = frame.linkSlot();
	const Value link = *linkSlot;
	if ((valueHeader(link) & FRAME_TYPE_MASK) != 0u) return executeSpecialReturn(frame, a, count, frameLinkFlags(link));
	// The caller is re-created from its frame slot, as ->BC_RET_Z does
	// (vm_arm.dasc: base from the CALL word's A, LFUNC from the frame slot,
	// LFUNC->field_pc, KBASE): its base lies `register` slots below this
	// frame's slot, its code is its closure's, and it resumes with its
	// function's registers (LuaJIT: base + framesize).
	Thread& thread = *m_activeThread;
	// The link is on the frame's real slot: below a variadic window's arguments.
	const i32 callerBase = static_cast<i32>(linkSlot - thread.stack.slots()) - static_cast<i32>(frameLinkRegister(link));
	const Value callerSlot = thread.stack.slots()[callerBase - 1];
	const auto callerTag = static_cast<ValueTag>(valueHeader(callerSlot) & FRAME_SLOT_TAG_MASK);
	CallFrame* caller = &thread.bindHandover(callerBase, 0u,
		executionImageForDomain(functionDomain(m_memory, callerTag, valuePayload(callerSlot))));
	const u32 resume = frameLinkIndex(link);
	PreparedCode& code = codeForFrame(*caller);
	caller->registers = thread.stack.subspan(static_cast<size_t>(callerBase), code.capacity);
	const auto result = callReceiver(*caller, code, resume);
	const auto placement = ValuePlacement::fit(count, result.selected(count));
	const int placed = placement.count();
	if (!frame.registers.containsRange(a, placement.copied)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	// Only an admitted return may publish the caller position.
	thread.setPc(code.firstPc + resume * INSTRUCTION_BYTES);
	if (placed > 0) {
		ValueSpan& registers = static_cast<u32>(result.base + placed) > code.capacity
			? ensureRegisterCapacity(*caller, result.base + placed - 1) : caller->registers;
		registers.copyFrom(frame.registers, result.base, a, placement.copied, placement.padded);
	}
	caller->placeResultTop(result, placed);
	thread.leaveFrame();
	resumeFrameBank(*thread.currentFrame);
	return true;
}

// A receiver may discard part or all of the produced range without reading it.
// Only needed when the full range would extend beyond the returning frame.
inline int returnSourceCount(CallFrame& frame, int produced, u32 flags) {
	Thread& thread = *frame.thread;
	if ((flags & FRAME_PROTECTED) != 0u) {
		const u32 index = frame.protectedIndex();
		const u32 protectedFlags = thread.protectedWord(index, ProtectedField::Flags);
		const auto kind = static_cast<ProtectedCallKind>(protectedFlags & PROTECTED_CALL_KIND_MASK);
		if (kind >= ProtectedCallKind::XPCallHandler)
			return kind == ProtectedCallKind::XPCallHandler ? std::min(1, produced) : 0;
		const auto result = thread.protectedResult(index);
		if ((protectedFlags & PROTECTED_CALL_PARENT) != 0u && result.implicit()) return 0;
		return std::clamp(result.selected(produced + 1) - 1, 0, produced);
	}
	if ((flags & FRAME_COMPLETION) != 0u) return produced;
	if (!frame.isFirstFrame()) return std::min(produced, frame.receiver(flags).selected(produced));
	const u32 resumer = thread.resumer();
	if (resumer == 0u) return produced;
	const CallResultPlacement result{0, ThreadRecord::read(*frame.controlMemory, resumer, ThreadField::ReturnCount)};
	return std::clamp(result.selected(produced + 1) - 1, 0, produced);
}

BMSX_NOINLINE inline bool CPU::executeSpecialReturn(CallFrame& frame, int a, int count, u32 flags) {
	if (!frame.registers.containsRange(a, count)) {
		const int copied = returnSourceCount(frame, count, flags);
		if (!frame.registers.containsRange(a, copied)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	}
	// Faults still belong to the returning frame until its source range is admitted.
	CallFrame* caller = publishCaller(frame, *frame.linkSlot());
	restoreEntryMultres(frame.linkSlot());
	if ((flags & FRAME_PROTECTED) != 0u) {
		const u32 continuation = frame.protectedIndex();
		const u32 protectedFlags = m_activeThread->protectedWord(continuation, ProtectedField::Flags);
		const auto kind = static_cast<ProtectedCallKind>(protectedFlags & PROTECTED_CALL_KIND_MASK);
		if (kind >= ProtectedCallKind::XPCallHandler) {
			const bool first = kind == ProtectedCallKind::XPCallHandler && count;
			const Value value = first ? frame.registers.get(a) : valueNil();
			m_activeThread->leaveFrame();
			resumeFrameBank();
			finishUnwindMethod(continuation, kind, value);
			finishConcatReturns();
			return false;
		}
		const auto result = m_activeThread->protectedResult(continuation);
		if ((protectedFlags & PROTECTED_CALL_PARENT) != 0u && result.implicit()) {
			m_activeThread->leaveFrame();
			resumeFrameBank();
			finishImplicitProtectedHandler(continuation, true);
			finishConcatReturns();
			return false;
		}
		finishProtectedCall(continuation, {&frame, nullptr, a, count});
		m_activeThread->leaveFrame();
		resumeFrameBank(); finishConcatReturns();
		return false;
	}
	if ((flags & FRAME_COMPLETION) != 0u) {
		m_completionValues.reserveCapacity(count);
		m_completionValues.view().copyFrom(frame.registers, 0, a, count);
		m_completionValueCount = count;
		m_activeThread->leaveFrame();
		resumeFrameBank();
		// The boundary frame of a host call (LuaJIT's FRAME_C, ->vm_return):
		// the run ends here. Without a caller the empty thread ends it.
		if (caller) m_runSignals |= RunReturned;
		return false;
	}
	const u32 resumer = caller ? 0u : m_activeThread->resumer();
	if (resumer != 0u) {
		Thread* thread = m_activeThread;
		const CallResultPlacement result{0, ThreadRecord::read(m_memory, resumer, ThreadField::ReturnCount)};
		const int copied = std::clamp(result.selected(count + 1) - 1, 0, count);
		thread->setStatus(ThreadStatus::Dead);
		returnToResumer({&frame, nullptr, a, copied}, true);
		thread->setStackTop(0);
		thread->leaveFrame(); finishConcatReturns();
		return false;
	}
	bool concat = false;
	if (!caller) {
		m_completionValues.reserveCapacity(count);
		m_completionValues.view().copyFrom(frame.registers, 0, a, count);
		m_completionValueCount = count;
	} else {
		const auto result = frame.receiver(flags);
		concat = result.isConcat();
		writeReturnValuesFromRegisters(*caller, result, frame, a, count);
	}
	m_activeThread->leaveFrame();
	resumeFrameBank();
	if (concat) { finishConcatReturns(); return false; }
	// A thread's first frame: nothing to rebind, the run ends.
	return caller != nullptr;
}

inline void CPU::executeVararg(CallFrame& frame, int a, int operand) {
	// LuaJIT's BC_VARG: the extras start numparams above the real frame slot,
	// which the Varg distance below the window locates.
	const u32 distance = frame.varargDistance();
	const u32 numParams = (frame.code ? *frame.code : codeForFrame(frame)).entry.numParams;
	const int available = frameVarargCount(distance, numParams);
	if (operand == VARARG_COUNT) {
		frame.registers.set(a, valueInteger(available));
		return;
	}
	const auto placement = ValuePlacement::fit(available, decodeValueCount(operand, available));
	const int count = placement.count();
	if (count != 0) {
		const int source = frame.stackBase() - static_cast<int>(distance) + static_cast<int>(numParams);
		ValueSpan& registers = ensureRegisterCapacity(frame, a + count - 1);
		registers.copyFrom(m_activeThread->stack, a, source, placement.copied, placement.padded);
	}
	// An open VARARG is an open producer (MULTRES, call_state.h).
	if (operand == 0) frame.setTop(a + count);
}
