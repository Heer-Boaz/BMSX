// Executable BLua32 handlers. Fields decode inline from the prepared word, as
// LuaJIT's ins_next decodes A/D: operand kinds are part of the opcode and
// operands were verified when the word was prepared.
//
// Read the performance contract above CPU::runLoop (cpu.cpp) before editing.
// In short, for every handler:
//  - `word` is the issuing word and ip already points past it. Use
//    CURRENT_PC / WORD_INDEX when a guest PC or index is needed; they are
//    derived, there is no `pc` variable.
//  - Change control only with DISPATCH_JUMP / DISPATCH_SKIP_NEXT (they record
//    the branch source for lastPc). Never assign ip directly.
//  - Write registers with SET_REGISTER_FAST / STORE_REGISTER / STORE_PRIMITIVE
//    on the fast path (admitted, typed stores). Not frame->registers.set().
//  - Before calling any helper that can fault, allocate, call out, read the
//    grant or move the stack: PUBLISH_SCALAR_FRONTIER(), then either
//    DISPATCH_CONTINUE() or RESUME_SCALAR_FRONTIER() before touching loop
//    state again.
//  - Leave the loop after an instruction with REQUEST_SCALAR_EXIT() (a dispatch
//    row swap), not with a flag that DISPATCH_NEXT would have to test.
//  - Debit the grant only through CHARGE_BUDGET (the loop-local grant, rule 8).
//    The member instructionBudgetRemaining is current only while published.

#define OP_A static_cast<int>(instructionA(word))
#define OP_B static_cast<int>(instructionB(word))
#define OP_C static_cast<int>(instructionC(word))
#define OP_D instructionD(word)
#define KVALUE(index) IMAGE.constPool.get(static_cast<size_t>(CODE.constantBase + static_cast<u32>(index)))
// Operands of an arithmetic word by its kind: VK, KV or VV.
#define ARITH_LEFT(bc, w) ((bc) >= BC_ARITH_FIRST_KV && (bc) < BC_ARITH_FIRST_VV \
	? KVALUE(instructionB(w)) : REG(instructionB(w)))
#define ARITH_RIGHT(bc, w) ((bc) < BC_ARITH_FIRST_KV ? KVALUE(instructionC(w)) : REG(instructionC(w)))
// A non-Number operand takes the CPU's arithmetic operation: string
// coercion, the event metamethod or the fault (lvm.c luaT_trybinTM).
// CALL A,B,C. ITERN calls an iterator that is not a traversal through the
// same path: its word has CALL's operand layout.
#define DISPATCH_CALL() do { \
	if constexpr (!Instrumented) { \
		if (enterLuaCall(thread, regs.slots(), instructionA(word), word, static_cast<u32>(ip - code->words.get()))) [[likely]] { \
			enteredIndex = 0u; \
			goto dispatch_enter_window; \
		} \
	} \
	PUBLISH_SCALAR_FRONTIER(); \
	if (executeCall(FRAME, OP_A, decodeValueCount(OP_B, -1), decodeValueCount(OP_C, -1))) DISPATCH_REBIND_FRAME(); \
	DISPATCH_CONTINUE(); \
} while (0)
#define DISPATCH_ARITHMETIC_SLOW(operation, destination, left, right) do { \
	PUBLISH_SCALAR_FRONTIER(); \
	if (executeArithmetic(FRAME, operation, destination, left, right)) DISPATCH_CONTINUE(); \
	RESUME_SCALAR_FRONTIER(); \
	DISPATCH_NEXT(); \
} while (0)

DISPATCH_INTERNAL(Refresh) {
	// The word was never prepared or its guest word changed (lj_dispatch_update:
	// the state lives in what dispatch reads, not in a per-instruction test).
	// Reached through the dispatch row (the dispatch copy's op byte), never
	// through a per-instruction "is this word prepared" test.
	if (!refreshWord(IMAGE, CODE, WORD_INDEX, !Instrumented)) {
		// The word was not issued: publish the predecessor's frontier, if any.
		const u32 pc = CURRENT_PC;
		if constexpr (!Instrumented) {
			const u32 previousPc = PREDECESSOR_PC(ip - 1);
			if (scalarFrame && previousPc != pc) publishScalarFrontier(*scalarFrame, previousPc, pc, budget);
			scalarFrame = nullptr;
			instructionBudgetRemaining = budget;
		}
		FRAME.setPc(pc);
		m_cop0Words[COP0_BAD_ADDRESS] = pc;
		enterInstructionFetchException(FRAME, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
		DISPATCH_CONTINUE();
	}
	// A Refresh word carries no operands: reload them with the prepared word.
	word = ip[-1];
	op = Instrumented ? singleStepOp(CODE, WORD_INDEX, instructionOp(word)) : instructionOp(word);
	goto dispatch_select;
}

DISPATCH_INTERNAL(Observe) {
	PUBLISH_SCALAR_FRONTIER();
	m_instructionObserver.observe(m_instructionObserver.context, IMAGE.executionDomainId, CURRENT_PC, REGS);
	RESUME_SCALAR_FRONTIER();
	// Leave after this instruction: the observer may change what the next one sees.
	// The exit takes effect at the next dispatch (dispatch_exit), after this
	// instruction has executed through the static row below.
	if constexpr (!Instrumented) REQUEST_SCALAR_EXIT();
	op = instructionOp(CODE.base[WORD_INDEX]);
	DISPATCH_OP();
}

DISPATCH_INTERNAL(ReservedInstruction)
	PUBLISH_SCALAR_FRONTIER();
	enterSynchronousException(FRAME, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
	DISPATCH_CONTINUE();

DISPATCH_INTERNAL(InvalidImageOperand)
	CHARGE_BUDGET(CODE.cycles(WORD_INDEX));
	throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
DISPATCH_INTERNAL(HotCall) {
	const bool entry = std::exchange(FRAME.hotCallEntry, false);
	if (entry) {
		const NativeTraceAnchor anchor{&CODE, CURRENT_PC, NativeTraceEvent::Call};
		if (m_nativeHotCounts.tick(anchor.counterPc(), anchor.event)) {
			PUBLISH_UNISSUED_FRONTIER();
			hotNativeRoot(FRAME, anchor);
			if (m_nativeTrace.phase == NativeTraceRecording::Recording) goto dispatch_select;
		}
	}
	op = instructionOp(CODE.base[WORD_INDEX]);
	DISPATCH_OP();
}

DISPATCH_INTERNAL(HotLoop) {
	const NativeTraceAnchor anchor{&CODE, CURRENT_PC, NativeTraceEvent::Loop};
	op = instructionOp(CODE.base[WORD_INDEX]);
	if (m_nativeHotCounts.tick(anchor.counterPc(), anchor.event)) {
		const bool taken = op == u8(Bc::JMP) || (op == u8(Bc::FORLOOP)
			? !isNil(nextNumericFor(REGS, OP_A)) : isTruthy(REG(OP_A)) == (op == u8(Bc::JMPIF)));
		if (taken) {
			PUBLISH_UNISSUED_FRONTIER();
			hotNativeRoot(FRAME, anchor);
		}
	}
	DISPATCH_OP();
}

DISPATCH_INTERNAL(Compiled) {
	FRAME.hotCallEntry = false;
	if constexpr (std::endian::native == std::endian::little) {
		if (const u32 pc = CURRENT_PC; !nativeState.replay || nativeState.replay->pc != pc) {
			nativeBlock = CODE.compiledEntry(pc);
			goto dispatch_native_block;
		}
		nativeState.replay.reset();
	}
	op = instructionOp(CODE.base[WORD_INDEX]);
	DISPATCH_OP();
}
#else
DISPATCH_INTERNAL(HotCall)
DISPATCH_INTERNAL(HotLoop)
DISPATCH_INTERNAL(Compiled)
	BMSX_UNREACHABLE();
#endif

// A fused pair executes its prepared successor as part of this dispatch.
DISPATCH_INTERNAL(FusedShlBxor)
DISPATCH_INTERNAL(FusedShrBxor)
DISPATCH_INTERNAL(FusedAddShl) {
	const u8 first = instructionOp(CODE.base[WORD_INDEX]);
	CHARGE_BUDGET(BC_CYCLES[first]);
	const Value left = ARITH_LEFT(first, word), right = ARITH_RIGHT(first, word);
	// The successor then dispatches on its own.
	if (!valuesAreNumbers(left, right)) DISPATCH_ARITHMETIC_SLOW(arithmeticOperation(first), OP_A, left, right);
	SET_REGISTER_FAST(OP_A, op == dispatchByte(DispatchOp::FusedAddShl) ? valueAdd(left, right)
		: valueInteger(op == dispatchByte(DispatchOp::FusedShlBxor)
			? luaShiftLeft(integerOperand(left), integerOperand(right)) : luaShiftRight(integerOperand(left), integerOperand(right))));
	const u32 second = CODE.base[WORD_INDEX + 1u];
	const u8 secondOp = instructionOp(second);
	// The second word issues as part of this dispatch: advance ip over it as
	// a fetch would. PREDECESSOR_PC(ip) then names the second word, and the
	// second word's own predecessor is the first: the pair was entered at its
	// first word, and m_runStart never lies ahead of the word being
	// executed (a straight-line run only moves forward; every transfer resets
	// it). A jump that lands on the second word dispatches it on its own.
	++ip;
	BMSX_TRACE_ONLY(traceScalarIssue(WORD_INDEX, secondOp);)
	CHARGE_BUDGET(BC_CYCLES[secondOp]);
	const Value secondLeft = ARITH_LEFT(secondOp, second), secondRight = ARITH_RIGHT(secondOp, second);
	if (!valuesAreNumbers(secondLeft, secondRight))
		DISPATCH_ARITHMETIC_SLOW(arithmeticOperation(secondOp), static_cast<int>(instructionA(second)), secondLeft, secondRight);
	const i32 x = integerOperand(secondLeft), y = integerOperand(secondRight);
	SET_REGISTER_FAST(static_cast<int>(instructionA(second)), valueInteger(op == dispatchByte(DispatchOp::FusedAddShl)
		? luaShiftLeft(x, y) : static_cast<i32>(static_cast<u32>(x) ^ static_cast<u32>(y))));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(MOV) {
	SET_REGISTER_FAST(OP_A, REG(OP_D));
	DISPATCH_NEXT();
}

#define DISPATCH_NUMERIC_MOVE(label, from, to) \
	DISPATCH_LABEL(label) { \
		const Value value = REG(OP_D); \
		if (valueTag(value) != ValueTag::from) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT); \
		SET_REGISTER_FAST(OP_A, valueFromTag(ValueTag::to, valuePayload(value))); \
		DISPATCH_NEXT(); \
	}

DISPATCH_NUMERIC_MOVE(MOVFI, Float, Integer)
DISPATCH_NUMERIC_MOVE(MOVIF, Integer, Float)

#undef DISPATCH_NUMERIC_MOVE

DISPATCH_LABEL(LOADK) {
	SET_REGISTER_FAST(OP_A, KVALUE(OP_D));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(LOADKR) {
	const u32 constantIndex = wordOperand(REG(OP_D));
	if (constantIndex >= IMAGE.constPool.size()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	SET_REGISTER_FAST(OP_A, IMAGE.constPool.get(constantIndex));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(KSMI) {
	SET_REGISTER_FAST(OP_A, valueInteger(instructionSD(word)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(KBOOL) {
	STORE_PRIMITIVE(OP_A, OP_D ? ValueTag::True : ValueTag::False);
	DISPATCH_NEXT();
}

DISPATCH_LABEL(LOADNIL) {
	const int a = OP_A;
	const int count = static_cast<int>(OP_D);
	if (count != 0) {
		REGS.clear(a, count);
	}
	DISPATCH_NEXT();
}

DISPATCH_LABEL(TBC) {
	const int a = OP_A;
	const auto closingTag = REGS.tag(a);
	BMSX_TRACE_ONLY(if (m_traceObserver) m_traceObserver->scalarPath(CURRENT_PC, closingTag == ValueTag::Nil ? "TBC:nil"
		: closingTag == ValueTag::False ? "TBC:false" : "TBC:register");)
	if (closingTag > ValueTag::False) {
		PUBLISH_SCALAR_FRONTIER();
		registerClosingSlot(FRAME, a, REG(a));
		DISPATCH_CONTINUE();
	}
	DISPATCH_NEXT();
}

// Lua 5.5 OP_ERRNNIL: a global declaration's initialization meets a defined global.
DISPATCH_LABEL(ERRNNIL) {
	if (REGS.tag(OP_A) != ValueTag::Nil) throw LuaExecutionError(LUA_FAULT_REASON_GLOBAL_DEFINED);
	DISPATCH_NEXT();
}

// Lua 5.5 OP_TFORPREP: the closing value goes below the control variable A.
DISPATCH_LABEL(ISNEXT) {
	const int a = OP_A;
	const Value closing = REG(a);
	STORE_REGISTER(a, REG(a - 1));
	STORE_REGISTER(a - 1, closing);
	DISPATCH_JUMP();
	if (valueTag(closing) > ValueTag::False) {
		PUBLISH_SCALAR_FRONTIER();
		registerClosingSlot(FRAME, a - 1, closing);
		DISPATCH_CONTINUE();
	}
	// Without a closing value, its slot can hold a traversal position.
	if (isNil(closing) && REGS.tag(a) == ValueTag::Nil && REG(a - 3) == valueBuiltinFunction(BuiltinFunctionId::Next)
		&& (REGS.tag(a - 2) == ValueTag::Table || REGS.tag(a - 2) == ValueTag::RomTable)) {
		STORE_REGISTER(a - 1, valueFromTag(ValueTag::KeyIndex, 0));
	}
	DISPATCH_NEXT();
}

DISPATCH_LABEL(ITERN) {
	const int a = OP_A;
	if (stepTableIterator(REGS, a, OP_C - 1)) DISPATCH_NEXT();
	// Any other iterator is CALL A,3,C on the iterator, state and control (Lua 5.5 OP_TFORCALL).
	STORE_REGISTER(a + 2, REG(a));
	STORE_REGISTER(a + 1, REG(a - 2));
	STORE_REGISTER(a, REG(a - 3));
	DISPATCH_CALL();
}

DISPATCH_LABEL(ITERL) {
	if (REGS.tag(OP_A) != ValueTag::Nil) { DISPATCH_JUMP(); }
	DISPATCH_NEXT();
}

DISPATCH_LABEL(GETGL) {
	SET_REGISTER_FAST(OP_A, m_globalBank.readSlot(OP_D));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(GETSGL) {
	SET_REGISTER_FAST(OP_A, m_systemGlobalBank.readSlot(OP_D));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SETGL) {
	m_globalBank.writeSlot(OP_D, REG(OP_A));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SETSGL) {
	m_systemGlobalBank.writeSlot(OP_D, REG(OP_A));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(GETI) {
	const int a = OP_A;
	const int c = OP_C;
	const Value tableValue = REG(OP_B);
	if (valueIsTable(tableValue)) {
		const TableRecord table(m_heap, valuePayload(tableValue));
		Value value;
		if (table.getIntegerArrayKey(c, value)) {
			SET_REGISTER_FAST(a, value);
			DISPATCH_NEXT();
		}
	}
	PUBLISH_SCALAR_FRONTIER();
	if (loadTableIndex(FRAME, a, tableValue, valueInteger(c))) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

#define DISPATCH_INTEGER_STORE(label, source) \
	DISPATCH_LABEL(label) { \
		const int b = OP_B; \
		const Value tableValue = REG(OP_A); \
		const Value value = (source); \
		if (valueIsTable(tableValue) \
			&& TableRecord(m_heap, valuePayload(tableValue)).tryAssignIntegerArrayKey(b, value)) { \
			DISPATCH_NEXT(); \
		} \
		PUBLISH_SCALAR_FRONTIER(); \
		if (storeTableIntegerIndex(FRAME, tableValue, b, value)) { \
			DISPATCH_CONTINUE(); \
		} \
		RESUME_SCALAR_FRONTIER(); \
		DISPATCH_NEXT(); \
	}

DISPATCH_INTEGER_STORE(SETI, REG(OP_C))
DISPATCH_INTEGER_STORE(SETIK, KVALUE(OP_C))

#undef DISPATCH_INTEGER_STORE

#define DISPATCH_FIELD_LOAD(label, self) \
	DISPATCH_LABEL(label) { \
		const int a = OP_A; \
		const Value base = REG(OP_B); \
		const StringId key = asStringId(KVALUE(OP_C)); \
		if constexpr (self) SET_REGISTER_FAST(a + 1, base); \
		TableLookupResult result; \
		if (valueIsTable(base)) { \
			const TableRecord table(m_heap, valuePayload(base)); \
			const Value own = table.getStringKey(key); \
			if (!isNil(own) || !table.metatableAddress()) { \
				SET_REGISTER_FAST(a, own); \
				DISPATCH_NEXT(); \
			} \
		} \
		TableRecord::finishIndex(m_heap, base, valueString(key), result); \
		if (result.status == TableLookupStatus::Resolved) { \
			SET_REGISTER_FAST(a, result.value); \
			DISPATCH_NEXT(); \
		} \
		PUBLISH_SCALAR_FRONTIER(); \
		if (finishTableRead(FRAME, a, valueString(key), result)) DISPATCH_CONTINUE(); \
		RESUME_SCALAR_FRONTIER(); \
		DISPATCH_NEXT(); \
	}

DISPATCH_FIELD_LOAD(GETFIELD, false)
DISPATCH_FIELD_LOAD(SELF, true)

#undef DISPATCH_FIELD_LOAD

#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
#define PROFILE_FIELD_STORE() (++m_diagnosticExecutionProfile.interpreterOpcodes.setfield)
#else
#define PROFILE_FIELD_STORE() ((void)0)
#endif

#define DISPATCH_FIELD_STORE(label, source) \
	DISPATCH_LABEL(label) { \
		PROFILE_FIELD_STORE(); \
		const Value base = REG(OP_A); \
		const StringId key = asStringId(KVALUE(OP_B)); \
		const Value value = (source); \
		i32 slot = TABLE_HASH_UNPROBED; \
		if (valueIsTable(base) && TableRecord(m_heap, valuePayload(base)).tryOverwriteString(key, value, slot)) { DISPATCH_NEXT(); } \
		PUBLISH_SCALAR_FRONTIER(); \
		if (storeTableFieldIndex(FRAME, base, key, value, slot)) { \
			DISPATCH_CONTINUE(); \
		} \
		RESUME_SCALAR_FRONTIER(); \
		DISPATCH_NEXT(); \
	}

DISPATCH_FIELD_STORE(SETFIELD, REG(OP_C))
DISPATCH_FIELD_STORE(SETFIELDK, KVALUE(OP_C))

#undef DISPATCH_FIELD_STORE
#undef PROFILE_FIELD_STORE

DISPATCH_LABEL(HALT) {
	PUBLISH_SCALAR_FRONTIER();
	haltUntilIrq();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(GETT) {
	const int a = OP_A;
	const Value tableValue = REG(OP_B);
	const Value key = REG(OP_C);
	i32 integerKey;
	if (valueIsTable(tableValue) && valueToInteger(key, integerKey)) {
		const TableRecord table(m_heap, valuePayload(tableValue));
		Value value;
		if (table.getIntegerArrayKey(integerKey, value)) {
			SET_REGISTER_FAST(a, value);
			DISPATCH_NEXT();
		}
	}
	if (valueIsString(key) || tableKeyIsGcIdentity(valueTag(key))) {
		if (valueIsTable(tableValue)) {
			const TableRecord table(m_heap, valuePayload(tableValue));
			const Value own = valueIsString(key) ? table.getStringKey(asStringId(key)) : table.getHash(key);
			if (!isNil(own) || !table.metatableAddress()) {
				SET_REGISTER_FAST(a, own);
				DISPATCH_NEXT();
			}
		}
		TableLookupResult result;
		TableRecord::finishIndex(m_heap, tableValue, key, result);
		if (result.status == TableLookupStatus::Resolved) {
			SET_REGISTER_FAST(a, result.value);
			DISPATCH_NEXT();
		}
		PUBLISH_SCALAR_FRONTIER();
		if (finishTableRead(FRAME, a, key, result)) DISPATCH_CONTINUE();
	} else {
		PUBLISH_SCALAR_FRONTIER();
		if (loadTableIndex(FRAME, a, tableValue, key)) DISPATCH_CONTINUE();
	}
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

#define DISPATCH_TABLE_STORE(label, source) \
	DISPATCH_LABEL(label) { \
		const Value tableValue = REG(OP_A); \
		const Value key = REG(OP_B); \
		const Value value = (source); \
		i32 integerKey; \
		if (valueIsTable(tableValue) \
			&& valueToInteger(key, integerKey) \
			&& TableRecord(m_heap, valuePayload(tableValue)).tryAssignIntegerArrayKey(integerKey, value)) { \
			DISPATCH_NEXT(); \
		} \
		if (tableKeyIsGcIdentity(valueTag(key)) && valueIsTable(tableValue) \
			&& TableRecord(m_heap, valuePayload(tableValue)).tryAssignIdentity(key, value)) { \
			DISPATCH_NEXT(); \
		} \
		i32 slot = TABLE_HASH_UNPROBED; \
		if (valueIsString(key) && valueIsTable(tableValue) && TableRecord(m_heap, valuePayload(tableValue)).tryOverwriteString(asStringId(key), value, slot)) { DISPATCH_NEXT(); } \
		PUBLISH_SCALAR_FRONTIER(); \
		const bool changedFrame = valueIsString(key) \
			? storeTableFieldIndex(FRAME, tableValue, asStringId(key), value, slot) \
			: storeTableIndex(FRAME, tableValue, key, value); \
		if (changedFrame) { \
			DISPATCH_CONTINUE(); \
		} \
		RESUME_SCALAR_FRONTIER(); \
		DISPATCH_NEXT(); \
	}

DISPATCH_TABLE_STORE(SETT, REG(OP_C))
DISPATCH_TABLE_STORE(SETTK, KVALUE(OP_C))

#undef DISPATCH_TABLE_STORE

DISPATCH_LABEL(SETLIST) {
	PUBLISH_SCALAR_FRONTIER();
	executeSetList(FRAME, OP_A, OP_D);
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(NEWT) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticExecutionProfile.interpreterOpcodes.newt;
#endif
	const int a = OP_A;
	PUBLISH_SCALAR_FRONTIER();
	const u32 table = allocateTable(OP_B, OP_C, LuaAllocationMode::Direct);
	RESUME_SCALAR_FRONTIER();
	SET_REGISTER_FAST(a, valueTable(table));
	DISPATCH_NEXT();
}

// vm_arm.dasc BC_TDUP: copy the template that the constant names.
DISPATCH_LABEL(TDUP) {
	const int a = OP_A;
	PUBLISH_SCALAR_FRONTIER();
	const u32 table = allocateTemplateTable(IMAGE.tableTemplates[valuePayload(KVALUE(OP_D))], LuaAllocationMode::Direct);
	RESUME_SCALAR_FRONTIER();
	SET_REGISTER_FAST(a, valueTable(table));
	DISPATCH_NEXT();
}

// Arithmetic in its three operand kinds (lj_bc.h ADDVN/ADDNV/ADDVV).
#define DISPATCH_ARITHMETIC_KIND(label, operation, leftExpr, rightExpr, expression) \
	DISPATCH_LABEL(label) { \
		const Value left = leftExpr, right = rightExpr; \
		if (!valuesAreNumbers(left, right)) DISPATCH_ARITHMETIC_SLOW(OpCode::operation, OP_A, left, right); \
		SET_REGISTER_FAST(OP_A, expression); \
		DISPATCH_NEXT(); \
	}
#define DISPATCH_ARITHMETIC(name, operation, expression) \
	DISPATCH_ARITHMETIC_KIND(name##VK, operation, REG(OP_B), KVALUE(OP_C), expression) \
	DISPATCH_ARITHMETIC_KIND(name##KV, operation, KVALUE(OP_B), REG(OP_C), expression) \
	DISPATCH_ARITHMETIC_KIND(name##VV, operation, REG(OP_B), REG(OP_C), expression)

DISPATCH_ARITHMETIC(ADD, ADD, valueAdd(left, right))
DISPATCH_ARITHMETIC(SUB, SUB, valueSubtract(left, right))
DISPATCH_ARITHMETIC(MUL, MUL, valueMultiply(left, right))
DISPATCH_ARITHMETIC(DIV, DIV, valueDivide(left, right))
DISPATCH_ARITHMETIC(MOD, MOD, valueModulo(left, right))
DISPATCH_ARITHMETIC(IDIV, FLOORDIV, valueFloorDivide(left, right))
DISPATCH_ARITHMETIC(POW, POW, valuePower(left, right))
DISPATCH_ARITHMETIC(BAND, BAND, valueInteger(integerOperand(left) & integerOperand(right)))
DISPATCH_ARITHMETIC(BOR, BOR, valueInteger(integerOperand(left) | integerOperand(right)))
DISPATCH_ARITHMETIC(BXOR, BXOR, valueInteger(integerOperand(left) ^ integerOperand(right)))
DISPATCH_ARITHMETIC(SHL, SHL, valueInteger(luaShiftLeft(integerOperand(left), integerOperand(right))))
DISPATCH_ARITHMETIC(SHR, SHR, valueInteger(luaShiftRight(integerOperand(left), integerOperand(right))))

#undef DISPATCH_ARITHMETIC
#undef DISPATCH_ARITHMETIC_KIND

DISPATCH_LABEL(CONCAT) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticExecutionProfile.interpreterOpcodes.concat;
#endif
	PUBLISH_SCALAR_FRONTIER();
	if (executeConcat(FRAME, OP_A, OP_B, OP_C)) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(CONCATN) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticExecutionProfile.interpreterOpcodes.concatn;
#endif
	PUBLISH_SCALAR_FRONTIER();
	if (executeConcatRange(FRAME, OP_A, OP_B, OP_C)) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(UNM) {
	const Value operand = REG(OP_D);
	if (!valueIsNumber(operand)) DISPATCH_ARITHMETIC_SLOW(OpCode::UNM, OP_A, operand, operand);
	SET_REGISTER_FAST(OP_A, valueNegate(operand));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(NOT) {
	const int a = OP_A;
	STORE_PRIMITIVE(a, REGS.tag(OP_D) <= ValueTag::False ? ValueTag::True : ValueTag::False);
	DISPATCH_NEXT();
}

DISPATCH_LABEL(LEN) {
	PUBLISH_SCALAR_FRONTIER();
	if (executeLength(FRAME, OP_A, REG(OP_D))) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(BNOT) {
	const Value operand = REG(OP_D);
	if (!valueIsNumber(operand)) DISPATCH_ARITHMETIC_SLOW(OpCode::BNOT, OP_A, operand, operand);
	SET_REGISTER_FAST(OP_A, valueInteger(static_cast<i32>(~static_cast<u32>(integerOperand(operand)))));
	DISPATCH_NEXT();
}

// A comparison skips its successor unless the result is the expected one.
#define DISPATCH_COMPARISON_KIND(label, operation, expected, leftExpr, rightExpr, test) \
	DISPATCH_LABEL(label) { \
		const Value operands[]{leftExpr, rightExpr}; \
		const auto predicate = test; \
		if (predicate == DEFERRED_COMPARISON) { \
			PUBLISH_SCALAR_FRONTIER(); \
			executeDeferredComparison(FRAME, OpCode::operation, expected, operands); \
			DISPATCH_CONTINUE(); \
		} \
		if (predicate != (expected)) { DISPATCH_SKIP_NEXT(); } \
		DISPATCH_NEXT(); \
	}
#define DISPATCH_COMPARISON(name, notName, operation, test) \
	DISPATCH_COMPARISON_KIND(name##VK, operation, true, REG(OP_B), KVALUE(OP_C), test) \
	DISPATCH_COMPARISON_KIND(notName##VK, operation, false, REG(OP_B), KVALUE(OP_C), test) \
	DISPATCH_COMPARISON_KIND(name##KV, operation, true, KVALUE(OP_B), REG(OP_C), test) \
	DISPATCH_COMPARISON_KIND(notName##KV, operation, false, KVALUE(OP_B), REG(OP_C), test) \
	DISPATCH_COMPARISON_KIND(name##VV, operation, true, REG(OP_B), REG(OP_C), test) \
	DISPATCH_COMPARISON_KIND(notName##VV, operation, false, REG(OP_B), REG(OP_C), test)

DISPATCH_COMPARISON(EQ, NE, EQ, testValueEquality(operands, m_memory.ramData()))
DISPATCH_COMPARISON(LT, NLT, LT, testValueOrder<OpCode::LT>(operands, m_stringPool))
DISPATCH_COMPARISON(LE, NLE, LE, testValueOrder<OpCode::LE>(operands, m_stringPool))

#undef DISPATCH_COMPARISON
#undef DISPATCH_COMPARISON_KIND

DISPATCH_LABEL(MFC0) {
	const int a = OP_A;
	const u32 field = OP_D;
	if (isUserMode()) {
		PUBLISH_SCALAR_FRONTIER();
		enterSynchronousException(FRAME, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		DISPATCH_CONTINUE();
	}
	if (!cop0FieldImplemented(static_cast<int>(field))) { PUBLISH_SCALAR_FRONTIER(); hardHalt(); DISPATCH_CONTINUE(); }
	const u32 value = field == COP0_EXEC ? 0u : m_cop0Words[field];
	SET_REGISTER_FAST(a, valueInteger(static_cast<i32>(value)));
	PUBLISH_SCALAR_FRONTIER();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(MTC0) {
	PUBLISH_SCALAR_FRONTIER();
	executeControlWrite(FRAME, OP_A, static_cast<int>(OP_D));
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(JMP) {
	const int a = OP_A;
	if (a != 0) {
		const u32 level = FRAME.stackBase() + a - 1u;
		FRAME.thread->closeUpvalues(level);
		const int closing = FRAME.thread->closingIndex(a - 1u);
		BMSX_TRACE_ONLY(if (m_traceObserver) m_traceObserver->scalarPath(CURRENT_PC, closing < 0 ? "JMP:no-closing-slot" : "JMP:run-close");)
		if (closing >= 0) {
			// Transfer first: the published frontier is then "JMP issued,
			// continue at its target" (lastPc = this JMP via m_runSource).
			DISPATCH_JUMP();
			PUBLISH_SCALAR_FRONTIER();
			closeJump(FRAME, closing, a - 1u);
			DISPATCH_CONTINUE();
		}
	}
	DISPATCH_JUMP();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(FORPREP) {
	if (!prepareNumericFor(REGS, OP_A, m_stringPool)) { DISPATCH_JUMP(); }
	DISPATCH_NEXT();
}

DISPATCH_LABEL(FORLOOP) {
	const int a = OP_A;
	const auto next = nextNumericFor(REGS, a);
	if (!isNil(next)) { STORE_REGISTER(a, next); DISPATCH_JUMP(); }
	DISPATCH_NEXT();
}

DISPATCH_LABEL(JMPIF) {
	if (REGS.tag(OP_A) > ValueTag::False) DISPATCH_JUMP();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(JMPIFNOT) {
	if (REGS.tag(OP_A) <= ValueTag::False) DISPATCH_JUMP();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(CLOSURE) {
	PUBLISH_SCALAR_FRONTIER();
	executeClosure(FRAME, OP_A, wordOperand(KVALUE(OP_D)));
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(CLOSUREREG) {
	PUBLISH_SCALAR_FRONTIER();
	executeClosure(FRAME, OP_A, wordOperand(REG(OP_D)));
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(GETUP) {
	const u32 index = OP_D;
	const u32 closure = FRAME.functionWord();
	if (index >= FRAME.captureCount()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	SET_REGISTER_FAST(OP_A, Upvalue::load(m_memory, ClosureRecord::captureAddress(m_memory, closure, index)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SETUP) {
	const u32 index = OP_D;
	const u32 closure = FRAME.functionWord();
	if (index >= FRAME.captureCount()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	Upvalue::store(m_heap, ClosureRecord::captureAddress(m_memory, closure, index), REG(OP_A));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(VARARG) {
	PUBLISH_SCALAR_FRONTIER();
	executeVararg(FRAME, OP_A, decodeValueCount(static_cast<int>(OP_D), -1));
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(CALL) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticExecutionProfile.interpreterOpcodes.call;
#endif
	DISPATCH_CALL();
}

DISPATCH_LABEL(RET) {
	if constexpr (!Instrumented) {
		enteredIndex = leaveLuaCall(thread, regs.slots(), regs.size(), instructionA(word), instructionD(word));
		if (enteredIndex != 0u) [[likely]] goto dispatch_enter_window;
	}
	PUBLISH_SCALAR_FRONTIER();
	if (executeReturn(FRAME, OP_A, decodeValueCount(static_cast<int>(OP_D), -1))) {
		DISPATCH_REBIND_FRAME();
	}
	DISPATCH_CONTINUE();
}

// Displaced memory access: address = reg[B] + C words.
#define DISPATCH_MEMORY(load, store, kind) \
	DISPATCH_LABEL(load) { \
		PUBLISH_SCALAR_FRONTIER(); \
		executeMemoryLoad(FRAME, OP_A, kind, wordOperand(REG(OP_B)) + (static_cast<u32>(OP_C) << 2u)); \
		DISPATCH_CONTINUE(); \
	} \
	DISPATCH_LABEL(store) { \
		PUBLISH_SCALAR_FRONTIER(); \
		if (!executeMemoryStore(FRAME, OP_A, kind, wordOperand(REG(OP_B)) + (static_cast<u32>(OP_C) << 2u))) DISPATCH_BLOCKED(); \
		DISPATCH_CONTINUE(); \
	}

DISPATCH_MEMORY(LDW, STW, MemoryAccessKind::Word)
DISPATCH_MEMORY(LDU8, STU8, MemoryAccessKind::U8)
DISPATCH_MEMORY(LDU16, STU16, MemoryAccessKind::U16LE)
DISPATCH_MEMORY(LDU32, STU32, MemoryAccessKind::U32LE)
DISPATCH_MEMORY(LDF32, STF32, MemoryAccessKind::F32LE)
DISPATCH_MEMORY(LDF64, STF64, MemoryAccessKind::F64LE)

#undef DISPATCH_MEMORY

DISPATCH_LABEL(STWORDS) {
	PUBLISH_SCALAR_FRONTIER();
	if (!executeWordStores(FRAME, wordOperand(REG(OP_B)), OP_A, OP_C)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(RFE) {
	PUBLISH_SCALAR_FRONTIER();
	returnFromException(FRAME);
	DISPATCH_CONTINUE();
}

#undef DISPATCH_CALL
#undef ARITH_RIGHT
#undef ARITH_LEFT
#undef KVALUE
#undef OP_D
#undef OP_C
#undef OP_B
#undef OP_A
