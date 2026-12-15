// Executable BLua32 handlers. Fields decode inline from the prepared word, as
// LuaJIT's ins_next decodes A/D: operand kinds are part of the opcode and
// operands were verified when the word was prepared.
//
// Read the performance contract above CPU::runLoop (interpreter/dispatch.cpp) before editing.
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
#define KVALUE(index) CODE.constants[index]
// A non-Number operand takes the CPU's arithmetic operation: string
// coercion, the event metamethod or the fault (lvm.c luaT_trybinTM).
// CALL A,B,C. ITERN calls an iterator that is not a traversal through the
// same path: its word has CALL's operand layout.
#define DISPATCH_CALL(tail) do { \
	int b = OP_B; \
	if (REGS.tag(OP_A) == ValueTag::Table) [[unlikely]] { \
		PUBLISH_SCALAR_FRONTIER(); \
		b = prepareTableCall(FRAME, OP_A, b); \
		RESUME_SCALAR_FRONTIER(); \
	} \
	if constexpr (PortableTransfers) { \
		enteredCode = enterLuaCall(*thread, regs, OP_A, b, tail ? 0u : frameCallLink(code->pcOf(ip), code->entry.codeAddress, OP_A)); \
		if (enteredCode) [[likely]] { \
			enteredIndex = 0u; \
			goto dispatch_enter_window; \
		} \
	} \
	PUBLISH_SCALAR_FRONTIER(); \
	if (executeCall(FRAME, word, decodeValueCount(b, -1))) DISPATCH_REBIND_FRAME(); \
	DISPATCH_CONTINUE(); \
} while (0)
#define DISPATCH_ARITHMETIC_SLOW(left, right) do { \
	PUBLISH_SCALAR_FRONTIER(); \
	if (executeArithmetic(*this, FRAME.registers, left, right, word)) DISPATCH_CONTINUE(); \
	RESUME_SCALAR_FRONTIER(); \
	DISPATCH_NEXT(); \
} while (0)

DISPATCH_INTERNAL(Refresh) {
	// The word was never prepared or its guest word changed (lj_dispatch_update:
	// the state lives in what dispatch reads, not in a per-instruction test).
	// Reached through the dispatch row (the dispatch copy's op byte), never
	// through a per-instruction "is this word prepared" test.
	if (!refreshWord(IMAGE, CODE, WORD_INDEX)) {
		// The word was not issued: publish the predecessor's frontier, if any.
		const u32 pc = CURRENT_PC;
		if constexpr (!Instrumented) {
			--ip;
			PUBLISH_SCALAR_FRONTIER();
		}
		m_cop0Words[COP0_BAD_ADDRESS] = pc;
		enterInstructionFetchException(FRAME, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
		DISPATCH_CONTINUE();
	}
#ifdef BMSX_ARM32_DISPATCH
	if constexpr (!Instrumented) {
		--ip;
		goto dispatch_word;
	}
#endif
	// A Refresh word carries no operands: reload them with the prepared word.
	word = ip[-1];
	op = instructionOp(word);
	goto dispatch_select;
}

DISPATCH_INTERNAL(Observe)
DISPATCH_INTERNAL(ObserveFault) {
	// vm_inshook: static handlers decode INS as well as OP.
	word = readLE32(instructionSource(IMAGE, CURRENT_PC));
	const u8 guest = instructionOp(word);
	op = op == dispatchByte(DispatchOp::Observe) ? guest
		: dispatchByte(guest < BC_COUNT ? DispatchOp::InvalidImageOperand : DispatchOp::ReservedInstruction);
	PUBLISH_SCALAR_FRONTIER();
	m_instructionObserver.observe(m_instructionObserver.context, IMAGE.executionDomainId, CURRENT_PC, REGS);
	RESUME_SCALAR_FRONTIER();
	// Leave after this instruction: the observer may change what the next one sees.
	// The exit takes effect at the next dispatch (dispatch_exit), after this
	// instruction has executed through the static row below.
	if constexpr (!Instrumented) REQUEST_SCALAR_EXIT();
	DISPATCH_OP();
}

DISPATCH_INTERNAL(ReservedInstruction)
	PUBLISH_SCALAR_FRONTIER();
	enterSynchronousException(FRAME, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
	DISPATCH_CONTINUE();

DISPATCH_INTERNAL(InvalidImageOperand)
	CHARGE_BUDGET(BC_CYCLES[*instructionSource(IMAGE, CURRENT_PC)]);
	throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);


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
	// BC_ITERC already placed the call before an ARM handoff.
	if (!ARM_HANDOFF) {
		const int a = OP_A;
		const auto tag = REGS.tag(a - 2);
		if (REGS.tag(a - 1) == ValueTag::KeyIndex && (tag == ValueTag::Table || tag == ValueTag::RomTable)) {
			const auto table = REGS.payload(a - 2), position = REGS.payload(a - 1);
			Value key, value;
			const u32 cursor = tag == ValueTag::Table
				? TableRecord(m_heap, table).nextStoredEntry(position, key, value)
				: m_heap.romTables.nextStoredEntry(table, position, key, value);
			STORE_REGISTER(a, key);
			const int count = OP_C - 1, placed = count > 1 && cursor != 0 ? 2 : 1;
			if (placed == 2) STORE_REGISTER(a + 1, value);
			if (count > placed) REGS.clear(a + placed, count - placed);
			STORE_REGISTER(a - 1, valueFromTag(ValueTag::KeyIndex, cursor));
			// vm_IITERN: consume ITERL A directly if it can issue.
			if (!Instrumented && budget > 0 && !SCALAR_EXIT_REQUESTED
				&& static_cast<u16>(word ^ *ip) == (u8(Bc::ITERN) ^ u8(Bc::ITERL))) {
				word = *ip++;
				DISPATCH_CHARGE(ITERL);
				if (cursor) DISPATCH_JUMP();
			}
			DISPATCH_NEXT();
		}
		STORE_REGISTER(a + 2, REG(a));
		STORE_REGISTER(a + 1, REG(a - 2));
		STORE_REGISTER(a, REG(a - 3));
	}
	DISPATCH_CALL(false);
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

// BC_TGETV, BC_TGETB and BC_TGETS differ only in the source of the
// key.
#define DISPATCH_TABLE_LOAD(label, source, self) \
	DISPATCH_LABEL(label) { \
		const int a = OP_A; \
		const Value base = REG(OP_B), key = (source); \
		if constexpr (self) SET_REGISTER_FAST(a + 1, base); \
		auto& result = window.lookup; \
		TableRecord::resolveIndex(m_heap, base, key, result); \
		if (result.status == TableLookupStatus::Resolved) { \
			SET_REGISTER_FAST(a, result.value); \
			DISPATCH_NEXT(); \
		} \
		PUBLISH_SCALAR_FRONTIER(); \
		finishTableRead(*this, a, key, result); \
		DISPATCH_CONTINUE(); \
	}

DISPATCH_TABLE_LOAD(GETI, valueInteger(OP_C), false)
DISPATCH_TABLE_LOAD(GETT, REG(OP_C), false)
DISPATCH_TABLE_LOAD(GETFIELD, KVALUE(OP_C), false)
DISPATCH_TABLE_LOAD(SELF, KVALUE(OP_C), true)
#undef DISPATCH_TABLE_LOAD

#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
#define PROFILE_FIELD_STORE() (++m_diagnosticOpcodeCounts.setfield)
#else
#define PROFILE_FIELD_STORE() ((void)0)
#endif

#define DISPATCH_TABLE_STORE(label, index, source, field) \
	DISPATCH_LABEL(label) { \
		if constexpr (field) { PROFILE_FIELD_STORE(); } \
		const Value base = REG(OP_A), key = (index), value = (source); \
		i32 slot = TABLE_HASH_UNPROBED; \
		if (valueIsTable(base) && TableRecord(m_heap, valuePayload(base)).tryAssign(key, value, slot)) { DISPATCH_NEXT(); } \
		PUBLISH_SCALAR_FRONTIER(); \
		if (storeTableIndex(*this, base, key, value, slot)) DISPATCH_CONTINUE(); \
		RESUME_SCALAR_FRONTIER(); \
		DISPATCH_NEXT(); \
	}

DISPATCH_TABLE_STORE(SETI, valueInteger(OP_B), REG(OP_C), false)
DISPATCH_TABLE_STORE(SETIK, valueInteger(OP_B), KVALUE(OP_C), false)
DISPATCH_TABLE_STORE(SETT, REG(OP_B), REG(OP_C), false)
DISPATCH_TABLE_STORE(SETTK, REG(OP_B), KVALUE(OP_C), false)
DISPATCH_TABLE_STORE(SETFIELD, KVALUE(OP_B), REG(OP_C), true)
DISPATCH_TABLE_STORE(SETFIELDK, KVALUE(OP_B), KVALUE(OP_C), true)
#undef DISPATCH_TABLE_STORE
#undef PROFILE_FIELD_STORE

DISPATCH_LABEL(HALT) {
	PUBLISH_SCALAR_FRONTIER();
	haltUntilIrq();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(SETLIST) {
	PUBLISH_SCALAR_FRONTIER();
	executeSetList(FRAME, OP_A, OP_D);
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(NEWT) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticOpcodeCounts.newt;
#endif
	const int a = OP_A;
	PUBLISH_SCALAR_FRONTIER();
	const u32 table = TableRecord::create(m_heap, OP_B, OP_C);
	RESUME_SCALAR_FRONTIER();
	SET_REGISTER_FAST(a, valueTable(table));
	DISPATCH_NEXT();
}

// vm_arm.dasc BC_TDUP: copy the template that the constant names.
DISPATCH_LABEL(TDUP) {
	const int a = OP_A;
	PUBLISH_SCALAR_FRONTIER();
	const u32 table = TableRecord::duplicate(m_heap, IMAGE.tableTemplates[valuePayload(KVALUE(OP_D))]);
	RESUME_SCALAR_FRONTIER();
	SET_REGISTER_FAST(a, valueTable(table));
	DISPATCH_NEXT();
}

// Arithmetic in its three operand kinds (lj_bc.h ADDVN/ADDNV/ADDVV).
#define DISPATCH_ARITHMETIC_KIND(label, leftExpr, rightExpr, expression) \
	DISPATCH_LABEL(label) { \
		const Value left = leftExpr, right = rightExpr; \
		if (!valuesAreNumbers(left, right)) DISPATCH_ARITHMETIC_SLOW(left, right); \
		SET_REGISTER_FAST(OP_A, expression); \
		DISPATCH_NEXT(); \
	}
#define DISPATCH_ARITHMETIC(name, expression) \
	DISPATCH_ARITHMETIC_KIND(name##VK, REG(OP_B), KVALUE(OP_C), expression) \
	DISPATCH_ARITHMETIC_KIND(name##KV, KVALUE(OP_B), REG(OP_C), expression) \
	DISPATCH_ARITHMETIC_KIND(name##VV, REG(OP_B), REG(OP_C), expression)

DISPATCH_ARITHMETIC(ADD, valueAdd(left, right))
DISPATCH_ARITHMETIC(SUB, valueSubtract(left, right))
DISPATCH_ARITHMETIC(MUL, valueMultiply(left, right))
DISPATCH_ARITHMETIC(DIV, valueDivide(left, right))
DISPATCH_ARITHMETIC(MOD, valueModulo(left, right))
DISPATCH_ARITHMETIC(IDIV, valueFloorDivide(left, right))
DISPATCH_ARITHMETIC(POW, valuePower(left, right))
DISPATCH_ARITHMETIC(BAND, valueInteger(integerOperand(left) & integerOperand(right)))
DISPATCH_ARITHMETIC(BOR, valueInteger(integerOperand(left) | integerOperand(right)))
DISPATCH_ARITHMETIC(BXOR, valueInteger(integerOperand(left) ^ integerOperand(right)))
DISPATCH_ARITHMETIC(SHL, valueInteger(luaShiftLeft(integerOperand(left), integerOperand(right))))
DISPATCH_ARITHMETIC(SHR, valueInteger(luaShiftRight(integerOperand(left), integerOperand(right))))

#undef DISPATCH_ARITHMETIC
#undef DISPATCH_ARITHMETIC_KIND

DISPATCH_LABEL(CONCAT) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticOpcodeCounts.concat;
#endif
	PUBLISH_SCALAR_FRONTIER();
	if (executeConcat(*this, FRAME.registers, word)) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(CONCATN) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticOpcodeCounts.concatn;
#endif
	PUBLISH_SCALAR_FRONTIER();
	if (executeConcat(*this, FRAME.registers, word)) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

#define DISPATCH_UNARY_MATH(op) \
	DISPATCH_LABEL(op) { \
		const Value operand = REG(OP_D); \
		if (!valueIsNumber(operand)) [[unlikely]] { \
			PUBLISH_SCALAR_FRONTIER(); \
			FRAME.registers.set(OP_A, valueUnaryMath<OpCode::op>(operand, m_stringPool)); \
			DISPATCH_CONTINUE(); \
		} \
		SET_REGISTER_FAST(OP_A, valueUnaryMath<OpCode::op>(operand, m_stringPool)); \
		DISPATCH_NEXT(); \
	}
DISPATCH_UNARY_MATH(ABS)
DISPATCH_UNARY_MATH(FLOOR)
DISPATCH_UNARY_MATH(CEIL)
DISPATCH_UNARY_MATH(ROUND)
#undef DISPATCH_UNARY_MATH

DISPATCH_LABEL(UNM) {
	const Value operand = REG(OP_D);
	if (!valueIsNumber(operand)) DISPATCH_ARITHMETIC_SLOW(operand, operand);
	SET_REGISTER_FAST(OP_A, valueNegate(operand));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(NOT) {
	const int a = OP_A;
	STORE_PRIMITIVE(a, REGS.tag(OP_D) <= ValueTag::False ? ValueTag::True : ValueTag::False);
	DISPATCH_NEXT();
}

DISPATCH_LABEL(LEN) {
	const Value operand = REG(OP_D);
	if (valueIsString(operand)) {
		SET_REGISTER_FAST(OP_A, valueInteger(m_stringPool.byteLength(asStringId(operand))));
		DISPATCH_NEXT();
	}
	PUBLISH_SCALAR_FRONTIER();
	if (executeLength(*this, FRAME.registers, OP_A, operand)) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(BNOT) {
	const Value operand = REG(OP_D);
	if (!valueIsNumber(operand)) DISPATCH_ARITHMETIC_SLOW(operand, operand);
	SET_REGISTER_FAST(OP_A, valueInteger(static_cast<i32>(~static_cast<u32>(integerOperand(operand)))));
	DISPATCH_NEXT();
}

// BC_ISLT / BC_ISEQV: a matching comparison can take its jump
// directly. UCLO and observers have their own opcodes.
// The JMP still issues at its own PC and pays its own tariff.
#define DISPATCH_COMPARISON_KIND(label, expected, leftExpr, rightExpr, test) \
	DISPATCH_LABEL(label) { \
		const Value operands[]{leftExpr, rightExpr}; \
		const auto predicate = test; \
		if (predicate == DEFERRED_COMPARISON) { \
			PUBLISH_SCALAR_FRONTIER(); \
			const auto matched = executeDeferredComparison(*this, operands[0], operands[1], op); \
			if (matched == DEFERRED_COMPARISON) DISPATCH_CONTINUE(); \
			RESUME_SCALAR_FRONTIER(); \
			if (!matched) DISPATCH_SKIP_NEXT(); \
		} else if (predicate != (expected)) { DISPATCH_SKIP_NEXT(); } \
		if (!Instrumented && budget > 0 && !SCALAR_EXIT_REQUESTED && instructionOp(*ip) == u8(Bc::JMP)) { \
			word = *ip++; \
			DISPATCH_CHARGE(JMP); \
			DISPATCH_JUMP(); \
		} \
		DISPATCH_NEXT(); \
	}
#define DISPATCH_COMPARISON(name, notName, test) \
	DISPATCH_COMPARISON_KIND(name##VK, true, REG(OP_B), KVALUE(OP_C), test) \
	DISPATCH_COMPARISON_KIND(notName##VK, false, REG(OP_B), KVALUE(OP_C), test) \
	DISPATCH_COMPARISON_KIND(name##KV, true, KVALUE(OP_B), REG(OP_C), test) \
	DISPATCH_COMPARISON_KIND(notName##KV, false, KVALUE(OP_B), REG(OP_C), test) \
	DISPATCH_COMPARISON_KIND(name##VV, true, REG(OP_B), REG(OP_C), test) \
	DISPATCH_COMPARISON_KIND(notName##VV, false, REG(OP_B), REG(OP_C), test)

DISPATCH_COMPARISON(EQ, NE, testValueEquality(operands, m_memory.ramData()))
DISPATCH_COMPARISON(LT, NLT, testValueOrder<OpCode::LT>(operands))
DISPATCH_COMPARISON(LE, NLE, testValueOrder<OpCode::LE>(operands))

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
	DISPATCH_JUMP();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(UCLO) {
	const u32 base = static_cast<u32>(REGS.slots() - thread->stack.slots());
	thread->closeUpvalues(base + OP_A);
	const int closing = thread->closingIndex(base, OP_A);
	DISPATCH_JUMP();
	if (closing >= 0) {
		PUBLISH_SCALAR_FRONTIER();
		closeJump(FRAME, closing, OP_A);
		DISPATCH_CONTINUE();
	}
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
	const Value function = newLuaFunction(*this, wordOperand(KVALUE(OP_D)), FRAME.registers);
	if (isNil(function)) DISPATCH_CONTINUE();
	FRAME.registers.set(OP_A, function);
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(CLOSUREREG) {
	PUBLISH_SCALAR_FRONTIER();
	const Value function = newLuaFunction(*this, wordOperand(REG(OP_D)), FRAME.registers);
	if (isNil(function)) DISPATCH_CONTINUE();
	FRAME.registers.set(OP_A, function);
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(GETUP) {
	const u32 index = OP_D;
	const Value function = frameSlotFunction(REGS.slots()[-1]);
	const u32 closure = valuePayload(function);
	if (index >= functionCaptureCount(m_memory, valueTag(function), closure)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	SET_REGISTER_FAST(OP_A, Upvalue::load(m_memory, ClosureRecord::captureAddress(m_memory, closure, index)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SETUP) {
	const u32 index = OP_D;
	const Value function = frameSlotFunction(REGS.slots()[-1]);
	const u32 closure = valuePayload(function);
	if (index >= functionCaptureCount(m_memory, valueTag(function), closure)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	Upvalue::store(m_heap, ClosureRecord::captureAddress(m_memory, closure, index), REG(OP_A));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(VARARG) {
	PUBLISH_SCALAR_FRONTIER();
	executeVararg(FRAME, OP_A, static_cast<int>(OP_D));
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(CALLT) {
	DISPATCH_CALL(true);
}
DISPATCH_LABEL(CALL) {
	// CALL can use a dynamically extended window. Check A before either path
	// reads the callee. ITERN already owns A..A+2 through its fixed extent.
	if (instructionA(word) >= REGS.size()) [[unlikely]] throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticOpcodeCounts.call;
#endif
	// fff_restv / fff_res: the result replaces the function. Growth
	// needs the published stack; ordinary padding stays in this window.
	if (REGS.tag(OP_A) == ValueTag::BuiltinFunction) {
		const auto id = asBuiltinFunctionId(REG(OP_A));
		if (auto scalar = SCALAR_BUILTINS[static_cast<size_t>(id)]) {
			const int base = OP_A + 1;
			const int argc = OP_B ? OP_B - 1 : std::max(FRAME.top() - base, 0);
			const int pad = std::max(OP_C - 2, 0);
			if (REGS.containsRange(base, std::max(argc, pad))) {
				CHARGE_BUDGET(BUILTIN_CYCLES[static_cast<size_t>(id)]);
				const Value result = scalar(*this, {REGS.slots() + base, static_cast<size_t>(argc)});
				if (OP_C != 1) SET_REGISTER_FAST(OP_A, result);
				if (!OP_C) FRAME.setTop(base);
				if (pad) REGS.clear(base, pad);
				DISPATCH_NEXT();
			}
		}
	}
	DISPATCH_CALL(false);
}

DISPATCH_INTERNAL(RET0)
DISPATCH_INTERNAL(RET1)
DISPATCH_LABEL(RET) {
	if constexpr (PortableTransfers) {
		enteredCode = leaveLuaCall(*thread, regs, OP_A, OP_D, op == dispatchByte(DispatchOp::RET1), enteredIndex);
		if (enteredCode) [[likely]] goto dispatch_enter_window;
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
#undef KVALUE
#undef OP_D
#undef OP_C
#undef OP_B
#undef OP_A
