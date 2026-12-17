// `word` is a CALL, CALLM, CALLT, CALLMT or ITERN with `argCount` arguments above A.
// True when a Lua function's frame runs; a builtin's frame is entered and
// runs at the loop's next admission (CPU::settle).
inline bool CPU::executeCall(CallFrame& frame, u32 word, int argCount) {
	const int a = instructionA(word);
	const bool tail = instructionOp(word) == u8(Bc::CALLT) || instructionOp(word) == u8(Bc::CALLMT);
	const Value callee = frame.registers.get(a);
	if (valueTagIsLuaFunction(valueTag(callee))) {
		pushFrame(frame, callee, a + 1, argCount, tail);
		return true;
	}
	if (!valueIsBuiltinFunction(callee)) throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
	// vm_arm.dasc ins_call into a fast function: it gets its frame as any callee.
	Thread& thread = *frame.thread;
	i32 slot = frame.stackBase() + a;
	if (tail) {
		const i32 real = frame.stackBase() - static_cast<i32>(frame.varargDistance()) - 1;
		replaceTailFrame(thread.stack, frame.stackBase(), real + 1, slot + 1, argCount, callee);
		slot = real;
	} else thread.stack.set(slot, frameSlotValue(callee, FRAME_MARK | frame.pc()));
	thread.enterBuiltin(slot, argCount);
	return false;
}

// The interpreter's Lua-to-Lua call and return, as LuaJIT's BC_CALL with
// BC_FUNCF and BC_RET (vm_arm.dasc). BC_CALL checks the callee's tag, stores
// the caller's PC in the frame slot and continues at LFUNC->pc; BC_FUNCF
// checks maxstack and nils the missing parameters; BC_RET tests the link's
// type bits, copies the results and takes the caller's base from the CALL
// word's A. None of them calls the runtime or stores L->base: BASE, PC and
// KBASE live in registers. Return 0 for the general executeCall/executeReturn
// paths.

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
	// The CALL selects the results. A discard reads no source and leaves
	// the slot as it is (BC_RET). One fixed result replaces the link directly.
	if (count == 1u && wanted == 2u) [[likely]] {
		if (receiver >= frameSize) [[unlikely]] return 0u;
		*slot = base[a];
	} else if (wanted != 1u) {
		if (wanted == 0u) placed = count;
		const u32 copied = std::min(count, placed);
		if (a + copied > capacity || receiver + placed > frameSize) [[unlikely]] return 0u;
		for (u32 index = 0; index < copied; ++index) slot[index] = base[a + index];
		for (u32 index = copied; index < placed; ++index) slot[index] = valueNil();
		if (wanted == 0u) thread.setAdmittedMultres(static_cast<i32>(placed));
	}
	regs.rebase(callerWindow, frameSize);
	kbase = Proto::k(guest, callerPc);
	return resume;
}

// LuaJIT's BC_RET (vm_arm.dasc) reads the frame link once and takes the
// ordinary Lua-to-Lua return inline (leaveLuaCall). Every other link leaves
// through the one return path.
inline bool CPU::executeReturn(CallFrame& frame, int a, int count) {
	const Value* const slot = frame.linkSlot();
	returnValues({*slot, static_cast<i32>(slot - frame.thread->stack.slots()), frame.stackBase() + a, count});
	return false;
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
	if (operand == 0) frame.setMultres(count);
}
