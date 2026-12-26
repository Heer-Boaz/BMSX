// Executable BLua32 handlers. Fields decode inline from the guest word, as
// LuaJIT's ins_next decodes A/D: operand kinds are part of the opcode, and
// bytecode is trusted (lj_parse.c is the only producer LuaJIT accepts too).
//
// Read the performance contract above CPU::runLoop (interpreter/dispatch.cpp) before editing.
// In short, for every handler:
//  - `word` is the issuing word and ip already points past it. Use
//    CURRENT_PC when a guest PC is needed; it is derived, there is no `pc`
//    variable.
//  - Change control only with DISPATCH_JUMP / DISPATCH_BRANCH, after any
//    helper that can fault: the faulting instruction is the word before the
//    published PC.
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
// lj_obj.h proto_kgc / proto_knumtv, off KBASE.
#define KGC(index) Proto::kgc(kbase, index)
#define KSTRING(index) valueString(KGC(index))
#define KNUM(index) Proto::kn(kbase, index)
// vm_arm.dasc ins_call: `nargs` arguments lie above the callee in A. A Lua
// callee continues at its bc[0]; anything else takes the runtime.
#define DISPATCH_CALL(supplied, tail) do { \
	int nargs = (supplied); \
	if (REGS.tag(OP_A) == ValueTag::Table) [[unlikely]] { \
		PUBLISH_SCALAR_FRONTIER(); \
		nargs = prepareTableCall(FRAME, OP_A, nargs + 1) - 1; \
		RESUME_SCALAR_FRONTIER(); \
	} \
	if constexpr (PortableTransfers) { \
		enteredPc = enterLuaCall(*thread, regs, OP_A, nargs, tail ? 0u : (FRAME_MARK | PC_OF(ip))); \
		if (enteredPc) [[likely]] goto dispatch_enter_window; \
	} \
	PUBLISH_SCALAR_FRONTIER(); \
	if (executeCall(FRAME, word, nargs)) DISPATCH_REBIND_FRAME(); \
	DISPATCH_CONTINUE(); \
} while (0)
// vm_arm.dasc BC_RET: `count` results from A.
#define DISPATCH_RETURN(produced) do { \
	const int count = (produced); \
	if constexpr (PortableTransfers) { \
		enteredPc = leaveLuaCall(*thread, regs, OP_A, count, kbase); \
		if (enteredPc) [[likely]] goto dispatch_enter_window; \
	} \
	PUBLISH_SCALAR_FRONTIER(); \
	if (executeReturn(FRAME, OP_A, count)) DISPATCH_REBIND_FRAME(); \
	DISPATCH_CONTINUE(); \
} while (0)
// A non-Number operand takes the CPU's arithmetic operation: string
// coercion, the event metamethod or the fault (lvm.c luaT_trybinTM).
#define DISPATCH_ARITHMETIC_SLOW(operation, left, right) do { \
	PUBLISH_SCALAR_FRONTIER(); \
	if (executeArithmetic(*this, FRAME.registers, left, right, OpCode::operation, OP_A)) DISPATCH_CONTINUE(); \
	RESUME_SCALAR_FRONTIER(); \
	DISPATCH_NEXT(); \
} while (0)

// BC_ISLT .. BC_ISNEP: the comparison decides the JMP that follows it.
#define DISPATCH_COMPARISON(label, expected, rightExpr, test) \
	DISPATCH_LABEL(label) { \
		const Value operands[]{REG(OP_A), rightExpr}; \
		const auto predicate = test; \
		if (predicate == DEFERRED_COMPARISON) [[unlikely]] { \
			PUBLISH_SCALAR_FRONTIER(); \
			const auto matched = executeDeferredComparison(*this, operands[0], operands[1], Bc::label); \
			if (matched == DEFERRED_COMPARISON) DISPATCH_CONTINUE(); \
			RESUME_SCALAR_FRONTIER(); \
			DISPATCH_BRANCH(matched); \
		} \
		DISPATCH_BRANCH(predicate == (expected)); \
	}

DISPATCH_COMPARISON(ISLT, true, REG(OP_D), testValueOrder<OpCode::LT>(operands))
DISPATCH_COMPARISON(ISGE, false, REG(OP_D), testValueOrder<OpCode::LT>(operands))
DISPATCH_COMPARISON(ISLE, true, REG(OP_D), testValueOrder<OpCode::LE>(operands))
DISPATCH_COMPARISON(ISGT, false, REG(OP_D), testValueOrder<OpCode::LE>(operands))
DISPATCH_COMPARISON(ISEQV, true, REG(OP_D), testValueEquality(operands, m_memory.guestBase()))
DISPATCH_COMPARISON(ISNEV, false, REG(OP_D), testValueEquality(operands, m_memory.guestBase()))
DISPATCH_COMPARISON(ISEQS, true, KSTRING(OP_D), testValueEquality(operands, m_memory.guestBase()))
DISPATCH_COMPARISON(ISNES, false, KSTRING(OP_D), testValueEquality(operands, m_memory.guestBase()))
DISPATCH_COMPARISON(ISEQN, true, KNUM(OP_D), testValueEquality(operands, m_memory.guestBase()))
DISPATCH_COMPARISON(ISNEN, false, KNUM(OP_D), testValueEquality(operands, m_memory.guestBase()))
#undef DISPATCH_COMPARISON

// BC_ISEQP / BC_ISNEP: D is the primitive's tag. No metamethod applies.
DISPATCH_LABEL(ISEQP) {
	DISPATCH_BRANCH(REGS.tag(OP_A) == static_cast<ValueTag>(OP_D));
}

DISPATCH_LABEL(ISNEP) {
	DISPATCH_BRANCH(REGS.tag(OP_A) != static_cast<ValueTag>(OP_D));
}

// BC_ISTC / BC_ISFC copy D to A when the jump is taken; BC_IST / BC_ISF only test.
DISPATCH_LABEL(ISTC) {
	const Value value = REG(OP_D);
	if (valueTag(value) <= ValueTag::False) DISPATCH_BRANCH(false);
	SET_REGISTER_FAST(OP_A, value);
	DISPATCH_BRANCH(true);
}

DISPATCH_LABEL(ISFC) {
	const Value value = REG(OP_D);
	if (valueTag(value) > ValueTag::False) DISPATCH_BRANCH(false);
	SET_REGISTER_FAST(OP_A, value);
	DISPATCH_BRANCH(true);
}

DISPATCH_LABEL(IST) {
	DISPATCH_BRANCH(REGS.tag(OP_D) > ValueTag::False);
}

DISPATCH_LABEL(ISF) {
	DISPATCH_BRANCH(REGS.tag(OP_D) <= ValueTag::False);
}

DISPATCH_LABEL(MOV) {
	SET_REGISTER_FAST(OP_A, REG(OP_D));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(NOT) {
	const int a = OP_A;
	STORE_PRIMITIVE(a, REGS.tag(OP_D) <= ValueTag::False ? ValueTag::True : ValueTag::False);
	DISPATCH_NEXT();
}

DISPATCH_LABEL(UNM) {
	const Value operand = REG(OP_D);
	if (!valueIsNumber(operand)) DISPATCH_ARITHMETIC_SLOW(UNM, operand, operand);
	SET_REGISTER_FAST(OP_A, valueNegate(operand));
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
	if (!valueIsNumber(operand)) DISPATCH_ARITHMETIC_SLOW(BNOT, operand, operand);
	SET_REGISTER_FAST(OP_A, valueInteger(static_cast<i32>(~static_cast<u32>(integerOperand(operand)))));
	DISPATCH_NEXT();
}

// Arithmetic in its three operand kinds (lj_bc.h ADDVN/ADDNV/ADDVV).
#define DISPATCH_ARITHMETIC_KIND(label, operation, leftExpr, rightExpr, expression) \
	DISPATCH_LABEL(label) { \
		const Value left = leftExpr, right = rightExpr; \
		if (!valuesAreNumbers(left, right)) DISPATCH_ARITHMETIC_SLOW(operation, left, right); \
		SET_REGISTER_FAST(OP_A, expression); \
		DISPATCH_NEXT(); \
	}
#define DISPATCH_ARITHMETIC(name, operation, expression) \
	DISPATCH_ARITHMETIC_KIND(name##VN, operation, REG(OP_B), KNUM(OP_C), expression) \
	DISPATCH_ARITHMETIC_KIND(name##NV, operation, KNUM(OP_C), REG(OP_B), expression) \
	DISPATCH_ARITHMETIC_KIND(name##VV, operation, REG(OP_B), REG(OP_C), expression)

DISPATCH_ARITHMETIC(ADD, ADD, valueAdd(left, right))
DISPATCH_ARITHMETIC(SUB, SUB, valueSubtract(left, right))
DISPATCH_ARITHMETIC(MUL, MUL, valueMultiply(left, right))
DISPATCH_ARITHMETIC(DIV, DIV, valueDivide(left, right))
DISPATCH_ARITHMETIC(MOD, MOD, valueModulo(left, right))
DISPATCH_ARITHMETIC(IDIV, FLOORDIV, valueFloorDivide(left, right))
#undef DISPATCH_ARITHMETIC

DISPATCH_ARITHMETIC_KIND(POW, POW, REG(OP_B), REG(OP_C), valuePower(left, right))
DISPATCH_ARITHMETIC_KIND(BAND, BAND, REG(OP_B), REG(OP_C), valueInteger(integerOperand(left) & integerOperand(right)))
DISPATCH_ARITHMETIC_KIND(BOR, BOR, REG(OP_B), REG(OP_C), valueInteger(integerOperand(left) | integerOperand(right)))
DISPATCH_ARITHMETIC_KIND(BXOR, BXOR, REG(OP_B), REG(OP_C), valueInteger(integerOperand(left) ^ integerOperand(right)))
DISPATCH_ARITHMETIC_KIND(SHL, SHL, REG(OP_B), REG(OP_C), valueInteger(luaShiftLeft(integerOperand(left), integerOperand(right))))
DISPATCH_ARITHMETIC_KIND(SHR, SHR, REG(OP_B), REG(OP_C), valueInteger(luaShiftRight(integerOperand(left), integerOperand(right))))
DISPATCH_ARITHMETIC_KIND(SAL, SAL, REG(OP_B), REG(OP_C), valueInteger(luaArithmeticShiftLeft(integerOperand(left), integerOperand(right))))
DISPATCH_ARITHMETIC_KIND(SAR, SAR, REG(OP_B), REG(OP_C), valueInteger(luaArithmeticShiftRight(integerOperand(left), integerOperand(right))))
#undef DISPATCH_ARITHMETIC_KIND

// BC_SHLI .. BC_SARI: a shift by the literal count C, 0..31. An integer
// shifts; any other operand takes the operation with the count C.
#define DISPATCH_SHIFT_LITERAL(label, operation, shifted) \
	DISPATCH_LABEL(label) { \
		const Value left = REG(OP_B); \
		if (valueIsInteger(left)) { \
			const u32 bits = static_cast<u32>(asInteger(left)); \
			SET_REGISTER_FAST(OP_A, valueInteger(static_cast<i32>(shifted))); \
			DISPATCH_NEXT(); \
		} \
		const Value right = valueInteger(static_cast<i32>(OP_C)); \
		if (!valueIsNumber(left)) DISPATCH_ARITHMETIC_SLOW(operation, left, right); \
		SET_REGISTER_FAST(OP_A, valueArithmetic(OpCode::operation, left, right)); \
		DISPATCH_NEXT(); \
	}
DISPATCH_SHIFT_LITERAL(SHLI, SHL, bits << OP_C)
DISPATCH_SHIFT_LITERAL(SHRI, SHR, bits >> OP_C)
DISPATCH_SHIFT_LITERAL(SALI, SAL, bits << OP_C)
DISPATCH_SHIFT_LITERAL(SARI, SAR, static_cast<i32>(bits) >> OP_C)
#undef DISPATCH_SHIFT_LITERAL

// BC_IDIVP2: A = B // 2^C. An integer shifts; any other operand divides.
DISPATCH_LABEL(IDIVP2) {
	const Value left = REG(OP_B);
	if (valueIsInteger(left)) {
		SET_REGISTER_FAST(OP_A, valueInteger(asInteger(left) >> OP_C));
		DISPATCH_NEXT();
	}
	const Value right = valueInteger(static_cast<i32>(1u << OP_C));
	if (!valueIsNumber(left)) DISPATCH_ARITHMETIC_SLOW(FLOORDIV, left, right);
	SET_REGISTER_FAST(OP_A, valueFloorDivide(left, right));
	DISPATCH_NEXT();
}

// BC_CAT: A = B .. ~ .. C.
DISPATCH_LABEL(CAT) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticOpcodeCounts.concat;
#endif
	PUBLISH_SCALAR_FRONTIER();
	if (executeConcat(*this, FRAME.registers, word)) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(KSTR) {
	SET_REGISTER_FAST(OP_A, KSTRING(OP_D));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(KSHORT) {
	SET_REGISTER_FAST(OP_A, valueInteger(instructionSD(word)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(KNUM) {
	SET_REGISTER_FAST(OP_A, KNUM(OP_D));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(KPRI) {
	STORE_PRIMITIVE(OP_A, static_cast<ValueTag>(OP_D));
	DISPATCH_NEXT();
}

// BC_KNIL: A through D.
DISPATCH_LABEL(KNIL) {
	const int a = OP_A;
	REGS.clear(a, static_cast<int>(OP_D) - a + 1);
	DISPATCH_NEXT();
}

DISPATCH_LABEL(UGET) {
	SET_REGISTER_FAST(OP_A, Upvalue::load(m_memory, ClosureRecord::captureAddress(m_memory, valuePayload(REGS.slots()[-1]), OP_D)));
	DISPATCH_NEXT();
}

// BC_USETV/S/N/P: upvalue A takes a register, a string, a number or a primitive.
#define DISPATCH_UPVALUE_STORE(label, source) \
	DISPATCH_LABEL(label) { \
		Upvalue::store(m_heap, ClosureRecord::captureAddress(m_memory, valuePayload(REGS.slots()[-1]), OP_A), source); \
		DISPATCH_NEXT(); \
	}
DISPATCH_UPVALUE_STORE(USETV, REG(OP_D))
DISPATCH_UPVALUE_STORE(USETS, KSTRING(OP_D))
DISPATCH_UPVALUE_STORE(USETN, KNUM(OP_D))
DISPATCH_UPVALUE_STORE(USETP, valueFromTag(static_cast<ValueTag>(OP_D)))
#undef DISPATCH_UPVALUE_STORE

DISPATCH_LABEL(UCLO) {
	const u32 base = static_cast<u32>(REGS.slots() - thread->stack.slots());
	thread->closeUpvalues(base + OP_A);
	if (thread->closingIndex(base, OP_A) >= 0) {
		// The __close returns to this word: it closes the next value, or jumps.
		PUBLISH_SCALAR_FRONTIER();
		closeScope(FRAME);
		DISPATCH_CONTINUE();
	}
	DISPATCH_JUMP();
	DISPATCH_NEXT();
}

// BC_FNEW: the child prototype is a kgc entry.
DISPATCH_LABEL(FNEW) {
	PUBLISH_SCALAR_FRONTIER();
	const Value function = newLuaFunction(*this, KGC(OP_D), FRAME.registers);
	FRAME.registers.set(OP_A, function);
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

// BC_TNEW: D holds the array size and the hash size's log2.
DISPATCH_LABEL(TNEW) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticOpcodeCounts.newt;
#endif
	const int a = OP_A;
	const u32 hashBits = OP_D >> TNEW_ARRAY_BITS;
	PUBLISH_SCALAR_FRONTIER();
	const u32 table = TableRecord::create(m_heap, OP_D & TNEW_ARRAY_MAX, hashBits ? 1u << hashBits : 0u);
	RESUME_SCALAR_FRONTIER();
	SET_REGISTER_FAST(a, valueTable(table));
	DISPATCH_NEXT();
}

// BC_TDUP: copy the static table record that the kgc entry names.
DISPATCH_LABEL(TDUP) {
	const int a = OP_A;
	const u32 record = KGC(OP_D);
	PUBLISH_SCALAR_FRONTIER();
	const u32 table = TableRecord::duplicate(m_heap, m_heap.romTables.tableTemplate(record));
	RESUME_SCALAR_FRONTIER();
	SET_REGISTER_FAST(a, valueTable(table));
	DISPATCH_NEXT();
}

// BC_TGETV, BC_TGETS and BC_TGETB differ only in the source of the key.
#define DISPATCH_TABLE_LOAD(label, source) \
	DISPATCH_LABEL(label) { \
		const int a = OP_A; \
		const Value base = REG(OP_B), key = (source); \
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

DISPATCH_TABLE_LOAD(TGETV, REG(OP_C))
DISPATCH_TABLE_LOAD(TGETS, KSTRING(OP_C))
DISPATCH_TABLE_LOAD(TGETB, valueInteger(OP_C))
#undef DISPATCH_TABLE_LOAD

#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
#define PROFILE_FIELD_STORE() (++m_diagnosticOpcodeCounts.setfield)
#else
#define PROFILE_FIELD_STORE() ((void)0)
#endif

// BC_TSETV, BC_TSETS and BC_TSETB: B[key] = A.
#define DISPATCH_TABLE_STORE(label, index, field) \
	DISPATCH_LABEL(label) { \
		if constexpr (field) { PROFILE_FIELD_STORE(); } \
		const Value base = REG(OP_B), key = (index), value = REG(OP_A); \
		i32 slot = TABLE_HASH_UNPROBED; \
		if (valueIsTable(base) && TableRecord(m_heap, valuePayload(base)).tryAssign(key, value, slot)) { DISPATCH_NEXT(); } \
		PUBLISH_SCALAR_FRONTIER(); \
		if (storeTableIndex(*this, base, key, value, slot)) DISPATCH_CONTINUE(); \
		RESUME_SCALAR_FRONTIER(); \
		DISPATCH_NEXT(); \
	}

DISPATCH_TABLE_STORE(TSETV, REG(OP_C), false)
DISPATCH_TABLE_STORE(TSETS, KSTRING(OP_C), true)
DISPATCH_TABLE_STORE(TSETB, valueInteger(OP_C), false)
#undef DISPATCH_TABLE_STORE
#undef PROFILE_FIELD_STORE

// BC_TSETM: the MULTRES values from A go into table A-1 from array index kn(D).
DISPATCH_LABEL(TSETM) {
	const u32 index = static_cast<u32>(asInteger(KNUM(OP_D)));
	PUBLISH_SCALAR_FRONTIER();
	executeSetMulti(FRAME, OP_A, index);
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

// BC_CALLM A,B,C / BC_CALLMT A,D: C or D fixed arguments, then MULTRES more.
DISPATCH_LABEL(CALLM) {
	DISPATCH_CALL(OP_C + FRAME.multres(), false);
}

DISPATCH_LABEL(CALL) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticOpcodeCounts.call;
#endif
	// fff_restv / fff_res: the result replaces the function. Growth
	// needs the published stack; ordinary padding stays in this window.
	if (REGS.tag(OP_A) == ValueTag::BuiltinFunction) {
		const auto id = asBuiltinFunctionId(REG(OP_A));
		if (auto scalar = SCALAR_BUILTINS[static_cast<size_t>(id)]) {
			const int base = OP_A + 1;
			const int argc = OP_C - 1;
			const int pad = std::max(OP_B - 2, 0);
			if (REGS.containsRange(base, std::max(argc, pad))) {
				CHARGE_BUDGET(BUILTIN_CYCLES[static_cast<size_t>(id)]);
				const Value result = scalar(*this, {REGS.slots() + base, static_cast<size_t>(argc)});
				if (OP_B != 1) SET_REGISTER_FAST(OP_A, result);
				if (!OP_B) FRAME.setMultres(1);
				if (pad) REGS.clear(base, pad);
				DISPATCH_NEXT();
			}
		}
	}
	DISPATCH_CALL(OP_C - 1, false);
}

DISPATCH_LABEL(CALLMT) {
	DISPATCH_CALL(static_cast<int>(OP_D) + FRAME.multres(), true);
}

DISPATCH_LABEL(CALLT) {
	DISPATCH_CALL(static_cast<int>(OP_D) - 1, true);
}

// BC_ITERN: a traversal position below A reads the table in place; any other
// iterator is called through CALL's path: the word has CALL's B and C.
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
			const int count = OP_B - 1, placed = count > 1 && cursor != 0 ? 2 : 1;
			if (placed == 2) STORE_REGISTER(a + 1, value);
			if (count > placed) REGS.clear(a + placed, count - placed);
			STORE_REGISTER(a - 1, valueFromTag(ValueTag::KeyIndex, cursor));
			// vm_IITERN: consume ITERL A directly if it can issue.
			if (budget > 0 && !SCALAR_EXIT_REQUESTED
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
	DISPATCH_CALL(OP_C - 1, false);
}

DISPATCH_LABEL(VARG) {
	PUBLISH_SCALAR_FRONTIER();
	executeVararg(FRAME, OP_A, OP_B, OP_C);
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

// Lua 5.5 OP_TFORPREP: the closing value goes below the control variable A.
DISPATCH_LABEL(ISNEXT) {
	const int a = OP_A;
	const Value closing = REG(a);
	STORE_REGISTER(a, REG(a - 1));
	STORE_REGISTER(a - 1, closing);
	if (valueTag(closing) > ValueTag::False) {
		PUBLISH_SCALAR_FRONTIER();
		registerClosingSlot(FRAME, a - 1, closing);
		RESUME_SCALAR_FRONTIER();
	}
	DISPATCH_JUMP();
	// Without a closing value, its slot can hold a traversal position.
	if (isNil(closing) && REGS.tag(a) == ValueTag::Nil && REG(a - 3) == valueBuiltinFunction(BuiltinFunctionId::Next)
		&& (REGS.tag(a - 2) == ValueTag::Table || REGS.tag(a - 2) == ValueTag::RomTable)) {
		STORE_REGISTER(a - 1, valueFromTag(ValueTag::KeyIndex, 0));
	}
	DISPATCH_NEXT();
}

DISPATCH_LABEL(RETM) {
	DISPATCH_RETURN(static_cast<int>(OP_D) + FRAME.multres());
}

DISPATCH_LABEL(RET) {
	DISPATCH_RETURN(static_cast<int>(OP_D) - 1);
}

DISPATCH_LABEL(RET0) {
	DISPATCH_RETURN(0);
}

DISPATCH_LABEL(RET1) {
	DISPATCH_RETURN(1);
}

DISPATCH_LABEL(FORI) {
	if (!prepareNumericFor(REGS, OP_A, m_stringPool)) { DISPATCH_JUMP(); }
	DISPATCH_NEXT();
}

DISPATCH_LABEL(FORL) {
	const int a = OP_A;
	const auto next = nextNumericFor(REGS, a);
	if (!isNil(next)) { STORE_REGISTER(a, next); DISPATCH_JUMP(); }
	DISPATCH_NEXT();
}

DISPATCH_LABEL(ITERL) {
	if (REGS.tag(OP_A) != ValueTag::Nil) { DISPATCH_JUMP(); }
	DISPATCH_NEXT();
}

DISPATCH_LABEL(JMP) {
	DISPATCH_JUMP();
	DISPATCH_NEXT();
}

// BC_FUNCF: the window is the supplied arguments (its size is NARGS). Check
// the stack for the frame, nil the missing parameters, load KBASE.
DISPATCH_LABEL(FUNCF) {
	{
		const u32 nargs = static_cast<u32>(regs.size()), frameSize = static_cast<u32>(OP_A);
		Value* const base = regs.slots();
		if (base + frameSize <= thread->stack.slots() + thread->stackCapacity) [[likely]] {
			const u32 pc = CURRENT_PC;
			for (u32 index = nargs; index < Proto::numParams(guest, pc); ++index) base[index] = valueNil();
			regs.rebase(base, frameSize);
			kbase = Proto::k(guest, pc);
			DISPATCH_NEXT();
		}
	}
	PUBLISH_SCALAR_FRONTIER();
	completeEntry(FRAME);
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

// BC_FUNCV: the window moves above the arguments; the slot below it names
// the distance down to the frame's real slot.
DISPATCH_LABEL(FUNCV) {
	{
		const u32 nargs = static_cast<u32>(regs.size()), frameSize = static_cast<u32>(OP_A);
		Value* const args = regs.slots();
		Value* const base = args + nargs + 1;
		if (base + frameSize <= thread->stack.slots() + thread->stackCapacity) [[likely]] {
			const u32 pc = CURRENT_PC, parameters = Proto::numParams(guest, pc);
			base[-1] = frameVarargSlotValue(frameSlotFunction(args[-1]), nargs + 1);
			u32 index = 0;
			for (; index < std::min(nargs, parameters); ++index) {
				base[index] = args[index];
				args[index] = valueNil();
			}
			for (; index < parameters; ++index) base[index] = valueNil();
			regs.rebase(base, frameSize);
			kbase = Proto::k(guest, pc);
			DISPATCH_NEXT();
		}
	}
	PUBLISH_SCALAR_FRONTIER();
	completeEntry(FRAME);
	RESUME_SCALAR_FRONTIER();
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

DISPATCH_LABEL(GETGL) {
	SET_REGISTER_FAST(OP_A, m_globalBank.readSlot(OP_D));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SETGL) {
	m_globalBank.writeSlot(OP_D, REG(OP_A));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(GETSGL) {
	SET_REGISTER_FAST(OP_A, m_systemGlobalBank.readSlot(OP_D));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SETSGL) {
	m_systemGlobalBank.writeSlot(OP_D, REG(OP_A));
	DISPATCH_NEXT();
}

// The word in D is a String id, as a rodata string field holds it.
DISPATCH_LABEL(MOVIS) {
	SET_REGISTER_FAST(OP_A, valueString(wordOperand(REG(OP_D))));
	DISPATCH_NEXT();
}

// Displaced memory access: address = reg[B] + C words. A complete access to
// RAM or ROM is resolved here. Device registers, faults, F64 and values that
// need conversion go to the bus (arm32/memory.dasc).
#define MEMORY_ADDRESS() (wordOperand(REG(OP_B)) + (static_cast<u32>(OP_C) << 2u))
#define DISPATCH_BUS_LOAD(kind, address) do { \
	PUBLISH_SCALAR_FRONTIER(); \
	executeMemoryLoad(FRAME, OP_A, kind, address); \
	DISPATCH_CONTINUE(); \
} while (0)
#define DISPATCH_BUS_STORE(kind, address) do { \
	PUBLISH_SCALAR_FRONTIER(); \
	if (!executeMemoryStore(FRAME, OP_A, kind, address)) DISPATCH_BLOCKED(); \
	DISPATCH_CONTINUE(); \
} while (0)
#define DISPATCH_LOAD(load, kind, width, tag, read) \
	DISPATCH_LABEL(load) { \
		const u32 address = MEMORY_ADDRESS(); \
		if ((address & ((width) - 1u)) == 0u && (address < RAM_BASE ? address + (width) <= systemRomSize \
			: address < CART_ROM_BASE ? address + (width) <= m_memory.ramBusEnd() : address - CART_ROM_BASE + (width) <= cartRomSize)) { \
			const u8* const source = guest + address; \
			SET_REGISTER_FAST(OP_A, valueFromTag(tag, read)); \
			DISPATCH_NEXT(); \
		} \
		DISPATCH_BUS_LOAD(kind, address); \
	}
#define DISPATCH_STORE(store, kind, width, tag, write) \
	DISPATCH_LABEL(store) { \
		const u32 address = MEMORY_ADDRESS(); \
		const Value value = REG(OP_A); \
		if ((address & ((width) - 1u)) == 0u && address >= RAM_BASE && address <= m_memory.ramBusEnd() - (width) && valueTag(value) == tag) { \
			u8* const target = m_memory.guestBase() + address; \
			const u32 payload = valuePayload(value); \
			write; \
			DISPATCH_NEXT(); \
		} \
		DISPATCH_BUS_STORE(kind, address); \
	}

DISPATCH_LOAD(LDW, MemoryAccessKind::Word, 4u, ValueTag::Integer, readLE32(source))
DISPATCH_LOAD(LDU8, MemoryAccessKind::U8, 1u, ValueTag::Integer, *source)
DISPATCH_LOAD(LDU16, MemoryAccessKind::U16LE, 2u, ValueTag::Integer, readLE16(source))
DISPATCH_LOAD(LDU32, MemoryAccessKind::U32LE, 4u, ValueTag::Integer, readLE32(source))
DISPATCH_LOAD(LDF32, MemoryAccessKind::F32LE, 4u, ValueTag::Float, readLE32(source))
DISPATCH_LABEL(LDF64) { DISPATCH_BUS_LOAD(MemoryAccessKind::F64LE, MEMORY_ADDRESS()); }
DISPATCH_LOAD(LDI8, MemoryAccessKind::I8, 1u, ValueTag::Integer, static_cast<u32>(static_cast<i32>(static_cast<i8>(*source))))
DISPATCH_LOAD(LDI16, MemoryAccessKind::I16LE, 2u, ValueTag::Integer, static_cast<u32>(static_cast<i32>(static_cast<i16>(readLE16(source)))))
DISPATCH_STORE(STW, MemoryAccessKind::Word, 4u, ValueTag::Integer, writeLE32(target, payload))
DISPATCH_STORE(STU8, MemoryAccessKind::U8, 1u, ValueTag::Integer, *target = static_cast<u8>(payload))
DISPATCH_STORE(STU16, MemoryAccessKind::U16LE, 2u, ValueTag::Integer, writeLE16(target, payload))
DISPATCH_STORE(STU32, MemoryAccessKind::U32LE, 4u, ValueTag::Integer, writeLE32(target, payload))
DISPATCH_STORE(STF32, MemoryAccessKind::F32LE, 4u, ValueTag::Float, writeLE32(target, payload))
DISPATCH_LABEL(STF64) { DISPATCH_BUS_STORE(MemoryAccessKind::F64LE, MEMORY_ADDRESS()); }
#undef DISPATCH_LOAD
#undef DISPATCH_STORE
#undef DISPATCH_BUS_LOAD
#undef DISPATCH_BUS_STORE
#undef MEMORY_ADDRESS

DISPATCH_LABEL(STWORDS) {
	PUBLISH_SCALAR_FRONTIER();
	if (!executeWordStores(FRAME, wordOperand(REG(OP_B)), OP_A, OP_C)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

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

DISPATCH_LABEL(RFE) {
	PUBLISH_SCALAR_FRONTIER();
	returnFromException(FRAME);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(HALT) {
	PUBLISH_SCALAR_FRONTIER();
	haltUntilIrq();
	DISPATCH_CONTINUE();
}

#undef DISPATCH_RETURN
#undef DISPATCH_CALL
#undef DISPATCH_ARITHMETIC_SLOW
#undef KNUM
#undef KSTRING
#undef KGC
#undef OP_D
#undef OP_C
#undef OP_B
#undef OP_A
