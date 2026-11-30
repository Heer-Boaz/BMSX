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
	else if (kind == ValueMoveKind::Tag) { SET_REGISTER_FAST(a, valueInteger(static_cast<u8>(m_registers.tag(b)))); }
	else if (kind == ValueMoveKind::Payload) { SET_REGISTER_FAST(a, valueFromTag(ValueTag::Integer, m_registers.payload(b))); }
	else if (kind == ValueMoveKind::FloatFromBits) { SET_REGISTER_FAST(a, valueFloatBits(m_registers.payload(b))); } else {
		const auto& registers = m_registers;
		if (kind == ValueMoveKind::ReadBase && registers.containsRange(a, 1)) {
			SET_REGISTER_FAST(a, valueInteger(m_registerBase));
			DISPATCH_NEXT();
		}
		if ((kind == ValueMoveKind::SetBase && registers.containsRange(b, 1)) || kind == ValueMoveKind::AddBase) {
			const u32 base = kind == ValueMoveKind::SetBase ? registers.payload(b)
				: static_cast<u32>(m_registerBase + b);
			const u32 width = m_cop0Words[COP0_CAPACITY];
			if (base <= width) {
				m_registerBase = base;
				m_registers = m_backingSlots.subspan(base, width - base);
				DISPATCH_NEXT();
			}
			PUBLISH_SCALAR_FRONTIER();
			m_cop0Words[COP0_BAD_ADDRESS] = base;
			enterSynchronousException(CPU_CAUSE_CODE_REGISTER_WINDOW);
			DISPATCH_CONTINUE();
		}
		if (kind == ValueMoveKind::ReadIndexed && registers.containsRange(a, 1) && registers.containsRange(b, 1)) {
			const u32 source = registers.payload(b);
			if (source < registers.size()) {
				SET_REGISTER_FAST(a, registers.get(source));
				DISPATCH_NEXT();
			}
			PUBLISH_SCALAR_FRONTIER();
			faultRegisterExtent(source + 1u);
			DISPATCH_CONTINUE();
		}
		if (kind == ValueMoveKind::WriteIndexed && registers.containsRange(a, 1) && registers.containsRange(b, 1)) {
			const u32 destination = registers.payload(a);
			if (destination < registers.size()) {
				SET_REGISTER_FAST(destination, registers.get(b));
				DISPATCH_NEXT();
			}
			PUBLISH_SCALAR_FRONTIER();
			faultRegisterExtent(destination + 1u);
			DISPATCH_CONTINUE();
		}
		PUBLISH_SCALAR_FRONTIER();
		enterSynchronousException(CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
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
		m_registers.clear(a, b);
		instructionBudgetRemaining -= b;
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

DISPATCH_LABEL(RESERVED_1D)
DISPATCH_LABEL(RESERVED_1F)
DISPATCH_LABEL(RESERVED_20)
DISPATCH_LABEL(RESERVED_21)
DISPATCH_LABEL(RESERVED_23)
DISPATCH_LABEL(RESERVED_24)
DISPATCH_LABEL(RESERVED_25)
DISPATCH_LABEL(RESERVED_14)
DISPATCH_LABEL(RESERVED_29)
DISPATCH_LABEL(RESERVED_2A)
DISPATCH_LABEL(RESERVED_0A) {
	PUBLISH_SCALAR_FRONTIER();
	enterSynchronousException(CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
	DISPATCH_CONTINUE();
}

#define DISPATCH_FLOAT_BINARY(name, operation) \
	DISPATCH_LABEL(name) { \
		const u32 left = readRKPayload(IMAGE, m_registers, decoded->b); \
		const u32 right = readRKPayload(IMAGE, m_registers, decoded->c); \
		m_registers.writeWord(decoded->a, operation(left, right)); \
		DISPATCH_NEXT(); \
	}

DISPATCH_FLOAT_BINARY(FADD, luaFloatAddBits)
DISPATCH_FLOAT_BINARY(FDIV, luaFloatDivideBits)
DISPATCH_FLOAT_BINARY(FSUB, luaFloatSubtractBits)
DISPATCH_FLOAT_BINARY(FMUL, luaFloatMultiplyBits)

#undef DISPATCH_FLOAT_BINARY

DISPATCH_LABEL(FNEG) {
	m_registers.writeWord(decoded->a, luaFloatNegateBits(m_registers.payload(decoded->b)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(ITOF) {
	const i32 word = static_cast<i32>(m_registers.payload(decoded->b));
	m_registers.writeWord(decoded->a, numberToF32Bits(static_cast<float>(word)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(FTOI) {
	i32 result;
	if (!luaFloatToInteger(m_registers.payload(decoded->b), result)) {
		PUBLISH_SCALAR_FRONTIER();
		enterSynchronousException(CPU_CAUSE_CODE_TRAP);
		DISPATCH_CONTINUE();
	}
	m_registers.writeWord(decoded->a, static_cast<u32>(result));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(HALT) {
	PUBLISH_SCALAR_FRONTIER();
	haltUntilIrq();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(SVC) {
	PUBLISH_SCALAR_FRONTIER();
	executeSupervisorCall(decoded->a, decoded->b);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(ADD) {
	const u32 left = readRKPayload(IMAGE, m_registers, decoded->b);
	const u32 right = readRKPayload(IMAGE, m_registers, decoded->c);
	SET_REGISTER_FAST(decoded->a, valueInteger(toSignedWord(left + right)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SUB) {
	const u32 left = readRKPayload(IMAGE, m_registers, decoded->b);
	const u32 right = readRKPayload(IMAGE, m_registers, decoded->c);
	SET_REGISTER_FAST(decoded->a, valueInteger(toSignedWord(left - right)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(MUL) {
	const u32 left = readRKPayload(IMAGE, m_registers, decoded->b);
	const u32 right = readRKPayload(IMAGE, m_registers, decoded->c);
	SET_REGISTER_FAST(decoded->a, valueInteger(toSignedWord(left * right)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(MOD)
DISPATCH_LABEL(FLOORDIV) {
	const i32 left = toSignedWord(readRKPayload(IMAGE, m_registers, decoded->b));
	const i32 right = toSignedWord(readRKPayload(IMAGE, m_registers, decoded->c));
	if (right == 0) throw IntegerDivideByZero{};
	const i32 result = decoded->op == static_cast<u8>(OpCode::MOD)
		? luaIntegerModulo(left, right) : luaIntegerFloorDivide(left, right);
	m_registers.writeWord(decoded->a, static_cast<u32>(result));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(BAND) {
	const i32 left = toSignedWord(readRKPayload(IMAGE, m_registers, decoded->b));
	const i32 right = toSignedWord(readRKPayload(IMAGE, m_registers, decoded->c));
	SET_REGISTER_FAST(decoded->a, valueInteger(left & right));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(BOR) {
	const i32 left = toSignedWord(readRKPayload(IMAGE, m_registers, decoded->b));
	const i32 right = toSignedWord(readRKPayload(IMAGE, m_registers, decoded->c));
	SET_REGISTER_FAST(decoded->a, valueInteger(left | right));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(BXOR) {
	const i32 left = toSignedWord(readRKPayload(IMAGE, m_registers, decoded->b));
	const i32 right = toSignedWord(readRKPayload(IMAGE, m_registers, decoded->c));
	SET_REGISTER_FAST(decoded->a, valueInteger(left ^ right));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SHL) {
	const i32 left = toSignedWord(readRKPayload(IMAGE, m_registers, decoded->b));
	const i32 right = toSignedWord(readRKPayload(IMAGE, m_registers, decoded->c));
	SET_REGISTER_FAST(decoded->a, valueInteger(luaShiftLeft(left, right)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SHR) {
	const i32 left = toSignedWord(readRKPayload(IMAGE, m_registers, decoded->b));
	const i32 right = toSignedWord(readRKPayload(IMAGE, m_registers, decoded->c));
	SET_REGISTER_FAST(decoded->a, valueInteger(luaShiftRight(left, right)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(BNOT) {
	const int a = decoded->a;
	const int b = decoded->b;
	const u32 val = m_registers.payload(b);
	const int32_t result = static_cast<int32_t>(~val);
	SET_REGISTER_FAST(a, valueInteger(result));
	DISPATCH_NEXT();
}

#define DISPATCH_WORD_COMPARISON(name, relation, decode) \
	DISPATCH_LABEL(name) { \
		const auto left = decode(readRKPayload(IMAGE, m_registers, decoded->b)); \
		const auto right = decode(readRKPayload(IMAGE, m_registers, decoded->c)); \
		if ((left relation right) != (decoded->a != 0)) DISPATCH_SKIP_NEXT(); \
		COMPARISON_FALLTHROUGH(); \
		DISPATCH_NEXT(); \
	}

DISPATCH_WORD_COMPARISON(IEQ, ==, u32)
DISPATCH_WORD_COMPARISON(ILT, <, i32)
DISPATCH_WORD_COMPARISON(ILE, <=, i32)
DISPATCH_WORD_COMPARISON(LTU, <, u32)
DISPATCH_WORD_COMPARISON(LEU, <=, u32)
DISPATCH_WORD_COMPARISON(FEQ, ==, f32BitsToNumber)
DISPATCH_WORD_COMPARISON(FLT, <, f32BitsToNumber)
DISPATCH_WORD_COMPARISON(FLE, <=, f32BitsToNumber)

#undef DISPATCH_WORD_COMPARISON

DISPATCH_LABEL(MFC0) {
	const int a = decoded->a;
	const int b = decoded->b;
	if (!cop0UserReadable(b) && isUserMode()) {
		PUBLISH_SCALAR_FRONTIER();
		enterSynchronousException(CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		DISPATCH_CONTINUE();
	}
	if (!cop0FieldImplemented(b)) { PUBLISH_SCALAR_FRONTIER(); hardHalt(); DISPATCH_CONTINUE(); }
	if (static_cast<size_t>(a) >= m_registers.size()) {
		PUBLISH_SCALAR_FRONTIER();
		faultRegisterExtent(a + 1);
		DISPATCH_CONTINUE();
	}
	const u32 value = b == COP0_EVENT_CYCLES ? static_cast<u32>(remainingDeviceCycles())
		: b == COP0_RAM_END ? m_memory.ramBusEnd()
		: cop0ReadAsZero(b) ? 0u : m_cop0Words[b];
	SET_REGISTER_FAST(a, valueInteger(static_cast<i32>(value)));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(MTC0) {
	PUBLISH_SCALAR_FRONTIER();
	executeControlWrite(decoded->a,decoded->b);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(JMP) {
	SET_NEXT_PC(decoded->bx());
	DISPATCH_NEXT();
}

DISPATCH_LABEL(JREG) {
	const u32 target = m_registers.payload(decoded->a);
	if ((target & (INSTRUCTION_BYTES - 1u)) != 0u) {
		PUBLISH_SCALAR_FRONTIER();
		enterSynchronousAddressException(CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, target);
		DISPATCH_CONTINUE();
	}
	if (decoded->c != 0) SET_REGISTER_FAST(decoded->b, valueInteger(toSignedWord(nextPc)));
	SET_NEXT_PC(target);
	DISPATCH_NEXT();
}

DISPATCH_LABEL(JAL) {
	SET_REGISTER_FAST(decoded->a, valueInteger(toSignedWord(nextPc)));
	SET_NEXT_PC(decoded->bx());
	DISPATCH_NEXT();
}

DISPATCH_LABEL(LOAD_PAIR) {
	PUBLISH_SCALAR_FRONTIER();
	executeWordPairLoad(decoded->a, readRKPayload(IMAGE, m_registers, decoded->b));
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(STORE_PAIR) {
	PUBLISH_SCALAR_FRONTIER();
	if (!executeWordPairStore(readRKPayload(IMAGE, m_registers, decoded->b), decoded->a)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(LOAD_MEM_D) {
	PUBLISH_SCALAR_FRONTIER();
	const u32 address = m_registers.payload(decoded->b) + (decoded->bx() << 2u);
	executeMemoryLoad(decoded->a, static_cast<MemoryAccessKind>(decoded->c), address);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(STORE_MEM_D) {
	PUBLISH_SCALAR_FRONTIER();
	const u32 address = m_registers.payload(decoded->b) + (decoded->bx() << 2u);
	if (!executeMemoryStore(decoded->a, static_cast<MemoryAccessKind>(decoded->c), address)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(STORE_MEM_WORDS_D) {
	PUBLISH_SCALAR_FRONTIER();
	const u32 address = m_registers.payload(decoded->b) + (decoded->bx() << 2u);
	if (!executeWordStores(address, decoded->a, decoded->c)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(LOAD_MEM) {
	PUBLISH_SCALAR_FRONTIER();
	const u32 address = readRKPayload(IMAGE, m_registers, decoded->b);
	executeMemoryLoad(decoded->a, static_cast<MemoryAccessKind>(decoded->c), address);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(STORE_MEM) {
	PUBLISH_SCALAR_FRONTIER();
	const u32 address = readRKPayload(IMAGE, m_registers, decoded->b);
	if (!executeMemoryStore(decoded->a, static_cast<MemoryAccessKind>(decoded->c), address)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(STORE_MEM_WORDS) {
	PUBLISH_SCALAR_FRONTIER();
	const u32 address = readRKPayload(IMAGE, m_registers, decoded->b);
	if (!executeWordStores(address, decoded->a, decoded->c)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(RFE) {
	PUBLISH_SCALAR_FRONTIER();
	returnFromException();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(LOADKR) {
	const int a = decoded->a;
	const int b = decoded->b;
	const u32 constantIndex = m_registers.payload(b);
	if (constantIndex >= IMAGE.constPool.size() || IMAGE.constPool.tag(constantIndex) == ValueTag::UnboundStringLiteral) {
		PUBLISH_SCALAR_FRONTIER();
		enterSynchronousException(CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
		DISPATCH_CONTINUE();
	}
	SET_REGISTER_FAST(a, IMAGE.constPool.get(constantIndex));
	DISPATCH_NEXT();
}
