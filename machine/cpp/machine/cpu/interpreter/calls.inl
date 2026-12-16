// `word` is a CALL, CALLM, CALLT, CALLMT or ITERN with `argCount` arguments above A.
inline bool CPU::executeCall(CallFrame& frame, u32 word, int argCount) {
	const int a = instructionA(word);
	const bool tail = instructionOp(word) == u8(Bc::CALLT) || instructionOp(word) == u8(Bc::CALLMT);
	const Value callee = frame.registers.get(a);
	if (valueTagIsLuaFunction(valueTag(callee))) {
		CallFrame* pushed = pushFrame(frame, callee, a + 1, argCount, nullptr, tail);
		return pushed != nullptr;
	}
	if (valueIsBuiltinFunction(callee)) {
		// vm_arm.dasc BC_CALLT label 5: a fast function inherits the
		// caller's CALL. Special links have no ordinary Lua receiver.
		if (tail) {
			const auto* linkSlot = frame.linkSlot();
			const auto link = *linkSlot;
			if (!(valueHeader(link) & FRAME_TYPE_MASK)) {
				Thread& thread = *frame.thread;
				const auto source = frame.stackBase() + a;
				const u32 site = frameInstruction(m_memory, link);
				const auto receiver = instructionA(site);
				const i32 slot = static_cast<i32>(linkSlot - thread.stack.slots());
				const i32 base = slot - static_cast<i32>(receiver);
				const u32 frameSize = functionValueRegisterCapacity(frameSlotFunction(thread.stack.get(base - 1)));
				thread.setPc(valueHeader(link) & ~FRAME_MARK);
				thread.bindHandover(base, std::max(frameSize, receiver + argCount + 1));
				thread.leaveFrame();
				thread.stack.copyFrom(thread.stack, slot, source, argCount + 1);
				word = instructionABC(u8(Bc::CALL), receiver, instructionB(site), 0);
			}
		}
		executeBuiltin(*this, word, asBuiltinFunctionId(callee), argCount);
		return false;
	}
	throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
}

// fff_fallback: the fast function has already identified the builtin
// and its argument extent. It borrows the caller's slots, not a Lua frame.
int CPU::executeBuiltin(CPU& cpu, u32 word, BuiltinFunctionId id, int argCount) {
#ifdef BMSX_ARM32_DISPATCH
	auto* window = cpu.m_armWindow;
	const bool fromArm = window && window->next;
	if (fromArm) cpu.fixArmStack();
#endif
	auto& frame = *cpu.m_activeThread->currentFrame;
	const int a = instructionA(word);
	if (!frame.registers.containsRange(a + 1, argCount)
		&& !frame.thread->stack.containsRange(frame.stackBase() + a + 1, argCount))
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const CallResultPlacement result = callReceiver(word);
	const int nres = cpu.runBuiltinFunction(id, frame, result, {&frame, nullptr, a + 1, argCount});
	if (cpu.m_returnedConcat.base) cpu.finishConcatReturns();
#ifdef BMSX_ARM32_DISPATCH
	// A direct extern rejoins fff_res. A published vmeta_call has no
	// assembly receiver: complete adjustment here, as on portable hosts.
	if (window && !cpu.m_runSignals && cpu.m_activeThread->currentFrame) {
		if (fromArm && nres && !cpu.m_heap.finalMarkPending()) {
			window->remaining = cpu.instructionBudgetRemaining;
			return nres;
		}
		window->resumeFrame(*cpu.m_activeThread);
	}
#endif
	if (nres) {
		const int count = nres - 1;
		if (result.open()) frame.setTop(a + count);
		else if (result.limit() > count) frame.registers.clear(a + count, result.limit() - count);
	}
	return 0;
}

// The interpreter's Lua-to-Lua call and return, as LuaJIT's BC_CALL with
// BC_FUNCF and BC_RET (vm_arm.dasc). BC_CALL checks the callee's tag, stores
// the caller's PC in the frame slot and continues at LFUNC->pc; BC_FUNCF
// checks maxstack and nils the missing parameters; BC_RET tests the link's
// type bits, copies the results and takes the caller's base from the CALL
// word's A. None of them calls the runtime or stores L->base: BASE, PC and
// KBASE live in registers. Return 0 for the general executeCall/executeReturn
// paths. Differences from LuaJIT:
//  - a frame slot must not be an open capture (CPU::pushFrame), so the
//    highest open capture is compared;
//  - the left frame slot becomes the plain function again: a register holds
//    a value, never link bits.

// ins_call: link the frame and make the `nargs` arguments the window; the
// callee's bc[0] completes the entry. Returns LFUNC->pc. A real CALL link is
// never zero; CALLT inherits its frame's link.
BMSX_ALWAYS_INLINE u32 CPU::enterLuaCall(Thread& thread, ValueSpan& regs, u32 a, u32 nargs, u32 link) {
	Value* slot = regs.slots() + a;
	const Value function = *slot;
	const ValueTag tag = valueTag(function);
	if (!valueTagIsLuaFunction(tag)) [[unlikely]] return 0u;
	const u32 oldBase = static_cast<u32>(regs.slots() - thread.stack.slots());
	const u32 argumentBase = link ? oldBase + a + 1 : oldBase - frameVarargDistance(regs.slots()[-1]);
	if (thread.hasOpenCaptures() && thread.openSlotTop() >= argumentBase) [[unlikely]] return 0u;
	if (!link) replaceTailFrame(thread.stack, oldBase, argumentBase, oldBase + a + 1, nargs, function);
	else *slot = frameSlotValue(function, link);
	regs.rebase(thread.stack.slots() + argumentBase, nargs);
	return functionPc(m_memory, tag, valuePayload(function));
}

// The result replaces the real link. Until admission succeeds, regs still
// names the callee, so a special return can publish it for the runtime.
// Returns the caller's resume pc and loads its KBASE.
BMSX_ALWAYS_INLINE u32 CPU::leaveLuaCall(Thread& thread, ValueSpan& regs, u32 a, u32 count, const u8*& kbase) {
	Value* const base = regs.slots();
	const size_t capacity = regs.size();
	Value* slot = base - 1;
	Value link = *slot;
	if ((valueHeader(link) & FRAME_TYPE_MASK) != 0u) [[unlikely]] {
		slot -= frameVarargDistance(link);
		link = *slot;
		if ((valueHeader(link) & FRAME_TYPE_MASK) != 0u) return 0u;
	}
	const u8* const guest = m_memory.guestBase();
	const u32 resume = valueHeader(link) & ~FRAME_MARK;
	const u32 site = readLE32(guest + resume - INSTRUCTION_BYTES);
	const u32 receiver = instructionA(site);
	Value* const callerWindow = slot - receiver;
	const u32 callerPc = functionPc(m_memory, frameSlotFunction(callerWindow[-1]));
	const u32 frameSize = Proto::frameSize(guest, callerPc);
	const u32 wanted = instructionB(site);
	u32 placed = wanted - 1u;
	// The CALL selects the results. A discard reads no source at all.
	// One fixed result replaces the link directly.
	if (wanted == 1u) {
		*slot = frameSlotFunction(link);
	} else if (count == 1u && wanted == 2u) [[likely]] {
		if (receiver >= frameSize) [[unlikely]] return 0u;
		*slot = base[a];
	} else {
		if (wanted == 0u) placed = count;
		const u32 copied = std::min(count, placed);
		if (a + copied > capacity || receiver + placed > frameSize) [[unlikely]] return 0u;
		if (placed == 0u) *slot = frameSlotFunction(link);
		for (u32 index = 0; index < copied; ++index) slot[index] = base[a + index];
		for (u32 index = copied; index < placed; ++index) slot[index] = valueNil();
		if (wanted == 0u) thread.setAdmittedMultres(static_cast<i32>(receiver + placed));
	}
	// The variadic link only survives if the results did not reach it.
	if (slot != base - 1 && slot + placed < base) [[unlikely]] base[-1] = frameSlotFunction(link);
	regs.rebase(callerWindow, frameSize);
	kbase = Proto::k(guest, callerPc);
	return resume;
}

// LuaJIT's BC_RET (vm_arm.dasc) reads the frame link once, takes the
// ordinary Lua-to-Lua return inline (copy results, restore BASE) and leaves
// for vmeta/C frames on the frame-type bits (`ands CARG1, PC, #FRAME_TYPE;
// bne ->BC_RETV1_Z`). Same shape here: one link read; a thread's first frame,
// detached activations and runtime continuations leave this path on its type.
inline bool CPU::executeReturn(CallFrame& frame, int a, int count) {
	const Value* const linkSlot = frame.linkSlot();
	const Value link = *linkSlot;
	const u32 type = valueHeader(link) & FRAME_TYPE_MASK;
	const bool prepend = type == FRAME_TYPE_PROTECTED && valueTag(linkSlot[-FrameControlSlot::Protected]) != ValueTag::Integer;
	if (type && !prepend) return executeSpecialReturn(frame, a, count, frameLinkFlags(link));
	// The caller is re-created from its frame slot, as ->BC_RET_Z does
	// (vm_arm.dasc: base from the CALL word's A, LFUNC from the frame slot,
	// LFUNC->field_pc, KBASE): its base lies `register` slots below this
	// frame's slot, its code is its closure's, and it resumes with its
	// function's registers (LuaJIT: base + framesize).
	Thread& thread = *m_activeThread;
	// The link is on the frame's real slot: below a variadic window's arguments.
	const bool delta = valueHeader(link) & FRAME_DELTA;
	const u32 site = delta ? 0u : frameInstruction(m_memory, link);
	const i32 receiver = static_cast<i32>(delta ? frameDeltaSlot(link) : instructionA(site));
	const i32 callerBase = static_cast<i32>(linkSlot - thread.stack.slots()) - receiver;
	const Value callerSlot = thread.stack.slots()[callerBase - 1];
	const u32 callerPc = functionPc(m_memory, frameSlotFunction(callerSlot));
	const u32 frameSize = Proto::frameSize(m_memory.guestBase(), callerPc);
	CallFrame* caller = &thread.bindHandover(callerBase, frameSize);
	const u32 resume = callerPc + frameLinkIndex(link, callerPc) * INSTRUCTION_BYTES;
	const auto result = callReceiver(delta ? readLE32(m_memory.guestBase() + resume - INSTRUCTION_BYTES) : site);
	// vm_returnp: the true prefix participates in CALL result adjustment.
	const int placed = result.selected(count + prepend);
	const auto placement = ValuePlacement::fit(count, placed - (prepend && placed));
	if (!frame.registers.containsRange(a, placement.copied)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	// Only an admitted return may publish the caller position.
	thread.setPc(resume);
	if (placed > 0) {
		ValueSpan& registers = static_cast<u32>(result.base + placed) > frameSize
			? ensureRegisterCapacity(*caller, result.base + placed - 1) : caller->registers;
		registers.copyFrom(frame.registers, result.base + prepend, a, placement.copied, placement.padded);
		if (prepend) registers.setPrimitive(result.base, ValueTag::True);
	}
	caller->placeResultTop(result, placed);
	thread.leaveFrame();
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
	return result.coroutineSourceCount(produced);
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
			finishUnwindMethod(continuation, kind, value);
			finishConcatReturns();
			return false;
		}
		const auto result = m_activeThread->protectedResult(continuation);
		if ((protectedFlags & PROTECTED_CALL_PARENT) != 0u && result.implicit()) {
			m_activeThread->leaveFrame();
			finishImplicitProtectedHandler(continuation, true);
			finishConcatReturns();
			return false;
		}
		finishProtectedCall(continuation, {&frame, nullptr, a, count});
		m_activeThread->leaveFrame();
		finishConcatReturns();
		return false;
	}
	if ((flags & FRAME_COMPLETION) != 0u) {
		m_completionValues.reserveCapacity(count);
		m_completionValues.view().copyFrom(frame.registers, 0, a, count);
		m_completionValueCount = count;
		m_activeThread->leaveFrame();
		// The boundary frame of a host call (LuaJIT's FRAME_C, ->vm_return):
		// the run ends here. Without a caller the empty thread ends it.
		if (caller) m_runSignals |= RunReturned;
		return false;
	}
	const u32 resumer = caller ? 0u : m_activeThread->resumer();
	if (resumer != 0u) {
		Thread* thread = m_activeThread;
		const CallResultPlacement result{0, ThreadRecord::read(m_memory, resumer, ThreadField::ReturnCount)};
		const int copied = result.coroutineSourceCount(count);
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
	if (concat) { finishConcatReturns(); return false; }
	// A thread's first frame: nothing to rebind, the run ends.
	return caller != nullptr;
}

// LuaJIT's BC_VARG A,B,C: B is the result count + 1 (0: all, into MULTRES),
// C is numparams. The extras start numparams above the real frame slot,
// which the Varg distance below the window locates.
inline void CPU::executeVararg(CallFrame& frame, int a, int operand, u32 numParams) {
	const u32 distance = frame.varargDistance();
	const int available = frameVarargCount(distance, numParams);
	if (operand == static_cast<int>(VARG_COUNT)) {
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
