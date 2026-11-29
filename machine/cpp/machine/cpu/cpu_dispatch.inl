DISPATCH_LABEL(WIDE) {
	PUBLISH_SCALAR_FRONTIER();
	hardHalt();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(MOV) {
	const int a = decoded->a;
	const int b = decoded->b;
	const auto kind = static_cast<ValueMoveKind>(decoded->c);
	if (kind == ValueMoveKind::Copy) { SET_REGISTER_FAST(a, REG(b)); }
	else if (kind == ValueMoveKind::Tag) { SET_REGISTER_FAST(a, valueInteger(static_cast<u8>(FRAME.registers.tag(b)))); }
	else if (kind == ValueMoveKind::Payload) { SET_REGISTER_FAST(a, valueFromTag(ValueTag::Integer, FRAME.registers.payload(b))); }
	else if (kind == ValueMoveKind::FloatFromBits) { SET_REGISTER_FAST(a, valueFloatBits(FRAME.registers.payload(b))); } else {
		const auto& registers = FRAME.registers;
		if (kind == ValueMoveKind::ReadTop && registers.containsRange(a, 1)) {
			const int before = Instrumented ? FRAME.registerTop() : registerTop;
			SET_REGISTER_FAST(a, valueInteger(std::max(before, 0)));
			DISPATCH_NEXT();
		}
		if (kind == ValueMoveKind::ReadBase && registers.containsRange(a, 1)) {
			SET_REGISTER_FAST(a, valueInteger(FRAME.registerBase()));
			DISPATCH_NEXT();
		}
		if ((kind == ValueMoveKind::SetBase && registers.containsRange(b, 1)) || kind == ValueMoveKind::AddBase) {
			const int oldBase = FRAME.registerBase();
			const u32 base = kind == ValueMoveKind::SetBase ? registers.payload(b)
				: static_cast<u32>(oldBase + b);
			const int width = FRAME.readWindow(FrameField::StackCapacity);
			if (base <= static_cast<u32>(width)) {
				const int selected = static_cast<int>(base);
				FRAME.setRegisterBase(selected, width);
				if constexpr (!Instrumented) {
					// Both frontiers still denote the same physical slot.
					registerTop += oldBase - selected;
					publishedTop += oldBase - selected;
				}
				DISPATCH_NEXT();
			}
		}
		if (kind == ValueMoveKind::ReadIndexed && registers.containsRange(a, 1) && registers.containsRange(b, 1)) {
			const u32 source = registers.payload(b);
			if (source < registers.size()) {
				SET_REGISTER_FAST(a, registers.get(source));
				DISPATCH_NEXT();
			}
		}
		if (kind == ValueMoveKind::WriteIndexed && registers.containsRange(a, 1) && registers.containsRange(b, 1)) {
			const u32 destination = registers.payload(a);
			if (destination < registers.size()) {
				SET_REGISTER_FAST(destination, registers.get(b));
				DISPATCH_NEXT();
			}
		}
		if (kind == ValueMoveKind::SetTopImmediate || (kind == ValueMoveKind::SetTop && registers.containsRange(b, 1))) {
			const u32 top = kind == ValueMoveKind::SetTopImmediate ? static_cast<u32>(a) : registers.payload(b);
			if (top <= registers.size()) {
				if constexpr (Instrumented) FRAME.setTop(static_cast<int>(top));
				else registerTop = static_cast<int>(top);
				DISPATCH_NEXT();
			}
		}
		PUBLISH_SCALAR_FRONTIER();
		enterSynchronousException(FRAME, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
		DISPATCH_CONTINUE();
	}
	DISPATCH_NEXT();
}

DISPATCH_LABEL(LOADK) {
	const int a = decoded->a;
	const uint32_t bx = decoded->bx();
	SET_REGISTER_FAST(a, IMAGE.constPool.get(static_cast<size_t>(bx)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(LOADNIL) {
	const int a = decoded->a;
	const int b = decoded->b;
	if (b != 0) {
		FRAME.registers.clear(a, b);
		instructionBudgetRemaining -= b;
		EXTEND_TOP(a + b);
	}
	DISPATCH_NEXT();
}

DISPATCH_LABEL(KNIL) {
	const int a = decoded->a;
	SET_REGISTER_FAST(a, valueNil());
	DISPATCH_NEXT();
}

DISPATCH_LABEL(KFALSE) {
	const int a = decoded->a;
	SET_REGISTER_FAST(a, valueBool(false));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(KTRUE) {
	const int a = decoded->a;
	SET_REGISTER_FAST(a, valueBool(true));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(K0) {
	const int a = decoded->a;
	SET_REGISTER_FAST(a, valueInteger(0));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(K1) {
	const int a = decoded->a;
	SET_REGISTER_FAST(a, valueInteger(1));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(KSMI) {
	const int a = decoded->a;
	const int sbx = decoded->sbx();
	SET_REGISTER_FAST(a, valueInteger(sbx));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(RESERVED_36)
DISPATCH_LABEL(RESERVED_38)
DISPATCH_LABEL(RESERVED_37)
DISPATCH_LABEL(RESERVED_39)
DISPATCH_LABEL(RESERVED_3A)
DISPATCH_LABEL(RESERVED_3C)
DISPATCH_LABEL(RESERVED_3E)
DISPATCH_LABEL(RESERVED_2F)
DISPATCH_LABEL(RESERVED_30)
DISPATCH_LABEL(RESERVED_2C)
DISPATCH_LABEL(RESERVED_2D)
DISPATCH_LABEL(RESERVED_2E)
DISPATCH_LABEL(RESERVED_1D)
DISPATCH_LABEL(RESERVED_0E)
DISPATCH_LABEL(RESERVED_21)
DISPATCH_LABEL(RESERVED_0A)
DISPATCH_LABEL(RESERVED_3B)
DISPATCH_LABEL(RESERVED_0F)
DISPATCH_LABEL(RESERVED_3D) {
	PUBLISH_SCALAR_FRONTIER();
	enterSynchronousException(FRAME, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(HALT) {
	PUBLISH_SCALAR_FRONTIER();
	haltUntilIrq();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(SVC) {
	PUBLISH_SCALAR_FRONTIER();
	executeSupervisorCall(FRAME, decoded->a, decoded->b);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(ADD) {
	const Value left = readRK(IMAGE, FRAME.registers, decoded->b);
	const Value right = readRK(IMAGE, FRAME.registers, decoded->c);
	const Value result = valueAdd(left, right);
	SET_REGISTER_FAST(decoded->a, result);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	OBSERVE_SCALAR_ARITHMETIC(left, right);
#endif
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SUB) {
	const Value left = readRK(IMAGE, FRAME.registers, decoded->b);
	const Value right = readRK(IMAGE, FRAME.registers, decoded->c);
	const Value result = valueSubtract(left, right);
	SET_REGISTER_FAST(decoded->a, result);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	OBSERVE_SCALAR_ARITHMETIC(left, right);
#endif
	DISPATCH_NEXT();
}

DISPATCH_LABEL(MUL) {
	const Value left = readRK(IMAGE, FRAME.registers, decoded->b);
	const Value right = readRK(IMAGE, FRAME.registers, decoded->c);
	const Value result = valueMultiply(left, right);
	SET_REGISTER_FAST(decoded->a, result);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	OBSERVE_SCALAR_ARITHMETIC(left, right);
#endif
	DISPATCH_NEXT();
}

DISPATCH_LABEL(DIV) {
	const Value left = readRK(IMAGE, FRAME.registers, decoded->b);
	const Value right = readRK(IMAGE, FRAME.registers, decoded->c);
	SET_REGISTER_FAST(decoded->a, valueDivide(left, right));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(MOD) {
	const Value left = readRK(IMAGE, FRAME.registers, decoded->b);
	const Value right = readRK(IMAGE, FRAME.registers, decoded->c);
	SET_REGISTER_FAST(decoded->a, valueModulo(left, right));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(FLOORDIV) {
	const Value left = readRK(IMAGE, FRAME.registers, decoded->b);
	const Value right = readRK(IMAGE, FRAME.registers, decoded->c);
	SET_REGISTER_FAST(decoded->a, valueFloorDivide(left, right));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(POW) {
	const Value left = readRK(IMAGE, FRAME.registers, decoded->b);
	const Value right = readRK(IMAGE, FRAME.registers, decoded->c);
	SET_REGISTER_FAST(decoded->a, valuePower(left, right));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(BAND) {
	const i32 left = integerOperand(readRK(IMAGE, FRAME.registers, decoded->b));
	const i32 right = integerOperand(readRK(IMAGE, FRAME.registers, decoded->c));
	SET_REGISTER_FAST(decoded->a, valueInteger(left & right));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(BOR) {
	const i32 left = integerOperand(readRK(IMAGE, FRAME.registers, decoded->b));
	const i32 right = integerOperand(readRK(IMAGE, FRAME.registers, decoded->c));
	SET_REGISTER_FAST(decoded->a, valueInteger(left | right));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(BXOR) {
	const i32 left = integerOperand(readRK(IMAGE, FRAME.registers, decoded->b));
	const i32 right = integerOperand(readRK(IMAGE, FRAME.registers, decoded->c));
	SET_REGISTER_FAST(decoded->a, valueInteger(left ^ right));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SHL) {
	const i32 left = integerOperand(readRK(IMAGE, FRAME.registers, decoded->b));
	const i32 right = integerOperand(readRK(IMAGE, FRAME.registers, decoded->c));
	SET_REGISTER_FAST(decoded->a, valueInteger(luaShiftLeft(left, right)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SHR) {
	const i32 left = integerOperand(readRK(IMAGE, FRAME.registers, decoded->b));
	const i32 right = integerOperand(readRK(IMAGE, FRAME.registers, decoded->c));
	SET_REGISTER_FAST(decoded->a, valueInteger(luaShiftRight(left, right)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(UNM) {
	const int a = decoded->a;
	const int b = decoded->b;
	const Value value = REG(b);
	SET_REGISTER_FAST(a, valueNegate(value));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(NOT) {
	const int a = decoded->a;
	const int b = decoded->b;
	SET_REGISTER_FAST(a, valueBool(!isTruthy(REG(b))));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(BNOT) {
	const int a = decoded->a;
	const int b = decoded->b;
	const Value value = REG(b);
	const uint32_t val = integerOperand(value);
	const int32_t result = static_cast<int32_t>(~val);
	SET_REGISTER_FAST(a, valueInteger(result));
	DISPATCH_NEXT();
}

#define DISPATCH_COMPARISON(name) \
	DISPATCH_LABEL(name) { \
		const Value operands[]{readRK(IMAGE, FRAME.registers, decoded->b), readRK(IMAGE, FRAME.registers, decoded->c)}; \
		const auto predicate = testValueComparison<OpCode::name>(operands); \
		if (predicate != (decoded->a != 0)) { \
			DISPATCH_SKIP_NEXT(); \
		} \
		COMPARISON_FALLTHROUGH(); \
		DISPATCH_NEXT(); \
	}

DISPATCH_COMPARISON(EQ)
DISPATCH_COMPARISON(LT)
DISPATCH_COMPARISON(LE)

#undef DISPATCH_COMPARISON

DISPATCH_LABEL(MFC0) {
	const int a = decoded->a;
	const int b = decoded->b;
	if (!cop0UserReadable(b) && isUserMode()) {
		PUBLISH_SCALAR_FRONTIER();
		enterSynchronousException(FRAME, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		DISPATCH_CONTINUE();
	}
	if (!cop0FieldImplemented(b)) { PUBLISH_SCALAR_FRONTIER(); hardHalt(); DISPATCH_CONTINUE(); }
	if (static_cast<size_t>(a) >= FRAME.registers.size()) {
		PUBLISH_SCALAR_FRONTIER();
		faultRegisterExtent(FRAME, a + 1);
		DISPATCH_CONTINUE();
	}
	const u32 value = b == COP0_EVENT_CYCLES ? static_cast<u32>(remainingDeviceCycles())
		: b == COP0_RAM_END ? m_memory.ramBusEnd()
		: b == COP0_CURRENT ? FRAME.thread->address : cop0ReadAsZero(b) ? 0u : m_cop0Words[b];
	SET_REGISTER_FAST(a, valueInteger(static_cast<i32>(value)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(MTC0) {
	PUBLISH_SCALAR_FRONTIER();
	executeControlWrite(FRAME,decoded->a,decoded->b);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(JMP) {
	SET_NEXT_PC(decoded->bx());
	DISPATCH_NEXT();
}

DISPATCH_LABEL(JREG) {
	const u32 target = FRAME.registers.payload(decoded->a);
	if ((target & (INSTRUCTION_BYTES - 1u)) != 0u) {
		PUBLISH_SCALAR_FRONTIER();
		enterSynchronousAddressException(FRAME, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, target);
		DISPATCH_CONTINUE();
	}
	if (decoded->c != 0) SET_REGISTER_FAST(decoded->b, valueInteger(toSignedWord(nextPc)));
	SET_NEXT_PC(target);
	DISPATCH_NEXT();
}

DISPATCH_LABEL(JMPIF) {
	const int a = decoded->a;
	const uint32_t bx = decoded->bx();
	if (isTruthy(REG(a))) {
		SET_NEXT_PC(bx);
	}
	DISPATCH_NEXT();
}

DISPATCH_LABEL(JMPIFNOT) {
	const int a = decoded->a;
	const uint32_t bx = decoded->bx();
	if (!isTruthy(REG(a))) {
		SET_NEXT_PC(bx);
	}
	DISPATCH_NEXT();
}

DISPATCH_LABEL(JAL) {
	SET_REGISTER_FAST(decoded->a, valueInteger(toSignedWord(nextPc)));
	SET_NEXT_PC(decoded->bx());
	DISPATCH_NEXT();
}

DISPATCH_LABEL(LOAD_MEM_D) {
	PUBLISH_SCALAR_FRONTIER();
	if (decoded->c == static_cast<u8>(MemoryAccessKind::F64LE)) instructionBudgetRemaining -= F64_ACCESS_EXTRA_CYCLES;
	const u32 address = FRAME.registers.payload(decoded->b) + (decoded->bx() << 2u);
	executeMemoryLoad(FRAME, decoded->a, static_cast<MemoryAccessKind>(decoded->c), address);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(STORE_MEM_D) {
	PUBLISH_SCALAR_FRONTIER();
	if (decoded->c == static_cast<u8>(MemoryAccessKind::F64LE)) instructionBudgetRemaining -= F64_ACCESS_EXTRA_CYCLES;
	const u32 address = FRAME.registers.payload(decoded->b) + (decoded->bx() << 2u);
	if (!executeMemoryStore(FRAME, decoded->a, static_cast<MemoryAccessKind>(decoded->c), address)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(STORE_MEM_WORDS_D) {
	PUBLISH_SCALAR_FRONTIER();
	const u32 address = FRAME.registers.payload(decoded->b) + (decoded->bx() << 2u);
	if (!executeWordStores(FRAME, address, decoded->a, decoded->c)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(LOAD_MEM) {
	PUBLISH_SCALAR_FRONTIER();
	if (decoded->c == static_cast<u8>(MemoryAccessKind::F64LE)) instructionBudgetRemaining -= F64_ACCESS_EXTRA_CYCLES;
	const u32 address = readRKPayload(IMAGE, FRAME.registers, decoded->b);
	executeMemoryLoad(FRAME, decoded->a, static_cast<MemoryAccessKind>(decoded->c), address);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(STORE_MEM) {
	PUBLISH_SCALAR_FRONTIER();
	if (decoded->c == static_cast<u8>(MemoryAccessKind::F64LE)) instructionBudgetRemaining -= F64_ACCESS_EXTRA_CYCLES;
	const u32 address = readRKPayload(IMAGE, FRAME.registers, decoded->b);
	if (!executeMemoryStore(FRAME, decoded->a, static_cast<MemoryAccessKind>(decoded->c), address)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(STORE_MEM_WORDS) {
	PUBLISH_SCALAR_FRONTIER();
	const u32 address = readRKPayload(IMAGE, FRAME.registers, decoded->b);
	if (!executeWordStores(FRAME, address, decoded->a, decoded->c)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(RFE) {
	PUBLISH_SCALAR_FRONTIER();
	returnFromException(FRAME);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(LOADKR) {
	const int a = decoded->a;
	const int b = decoded->b;
	const u32 constantIndex = FRAME.registers.payload(b);
	if (constantIndex >= IMAGE.constPool.size() || IMAGE.constPool.tag(constantIndex) == ValueTag::UnboundStringLiteral) {
		PUBLISH_SCALAR_FRONTIER();
		enterSynchronousException(FRAME, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
		DISPATCH_CONTINUE();
	}
	SET_REGISTER_FAST(a, IMAGE.constPool.get(constantIndex));
	DISPATCH_NEXT();
}
