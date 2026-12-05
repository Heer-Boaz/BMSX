DISPATCH_INTERNAL(InvalidImageOperand)
	throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);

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
	else if (kind == ValueMoveKind::FloatBits || kind == ValueMoveKind::FloatFromBits) {
		const Value value = REG(b);
		const ValueTag source = kind == ValueMoveKind::FloatBits ? ValueTag::Float : ValueTag::Integer;
		if (valueTag(value) != source) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		SET_REGISTER_FAST(a, valueFromTag(kind == ValueMoveKind::FloatBits ? ValueTag::Integer : ValueTag::Float, valuePayload(value)));
	} else {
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
		EXTEND_TOP(a + b);
	}
	DISPATCH_NEXT();
}

DISPATCH_LABEL(TBC) {
	if (FRAME.registers.tag(decoded->a) > ValueTag::False) {
		PUBLISH_SCALAR_FRONTIER();
		registerClosingSlot(FRAME, decoded->a, REG(decoded->a));
		DISPATCH_CONTINUE();
	}
	DISPATCH_NEXT();
}

DISPATCH_LABEL(KBOOL) {
	SET_REGISTER_FAST(decoded->a, valueBool(decoded->b != 0));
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

DISPATCH_LABEL(ISNEXT) {
	const int a = decoded->a;
	if (REG(a) == valueBuiltinFunction(BuiltinFunctionId::Next)
		&& FRAME.registers.tag(a + 1) == ValueTag::Table && FRAME.registers.tag(a + 2) == ValueTag::Nil) {
		FRAME.registers.set(a + 2, valueFromTag(ValueTag::KeyIndex, 0));
		SET_NEXT_PC(decoded->bx());
	}
	DISPATCH_NEXT();
}

DISPATCH_LABEL(ITERN) {
	if (stepTableIterator(FRAME.registers, decoded->a, decoded->b, decoded->c)) {
		EXTEND_TOP(decoded->b + decoded->c);
		DISPATCH_SKIP_NEXT();
	}
	DISPATCH_NEXT();
}

DISPATCH_LABEL(KSMI) {
	const int a = decoded->a;
	const int sbx = decoded->sbx();
	SET_REGISTER_FAST(a, valueInteger(sbx));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(GETGL) {
	const int a = decoded->a;
	const uint32_t bx = decoded->bx();
	SET_REGISTER_FAST(a, (decoded->b ? m_systemGlobalBank : m_globalBank).readSlot(bx));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SETGL) {
	const int a = decoded->a;
	const uint32_t bx = decoded->bx();
	(decoded->b ? m_systemGlobalBank : m_globalBank).writeSlot(bx, REG(a));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(GETI) {
	const int a = decoded->a;
	const int b = decoded->b;
	const int c = decoded->c;
	const Value tableValue = REG(b);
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

DISPATCH_LABEL(SETI) {
	const int a = decoded->a;
	const int b = decoded->b;
	const int rkC = decoded->c;
	const Value tableValue = REG(a);
	const Value& value = readRK(IMAGE, FRAME.registers, rkC);
	if (valueIsTable(tableValue)
		&& TableRecord(m_heap, valuePayload(tableValue)).tryAssignIntegerArrayKey(b, value)) {
		DISPATCH_NEXT();
	}
	PUBLISH_SCALAR_FRONTIER();
	if (storeTableIntegerIndex(FRAME, tableValue, b, value)) {
		if (allocationParked()) return RunResult::ParkedAllocation;
		DISPATCH_CONTINUE();
	}
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(GETFIELD)
DISPATCH_LABEL(SELF) {
	const int a = decoded->a;
	const Value base = REG(decoded->b);
	const StringId key = asStringId(IMAGE.constPool.get(static_cast<size_t>(decoded->c)));
	if (decoded->op == static_cast<u8>(OpCode::SELF)) SET_REGISTER_FAST(a + 1, base);
	int& predicted = TABLE_CACHE_SLOT();
	if (valueIsTable(base)) {
		const u8* ram = m_memory.ramData();
		const u8* header = ram + (valuePayload(base) & RAM_RECORD_WORD_MASK);
		if (static_cast<u32>(predicted) < readLE32(header + static_cast<u32>(TableHeader::Hash))) {
			const u8* node = ram + (readLE32(header + static_cast<u32>(TableHeader::HashStorage)) & RAM_RECORD_WORD_MASK)
				+ (static_cast<u32>(predicted) << HASH_NODE_SHIFT);
			const auto tag = static_cast<ValueTag>(node[static_cast<u32>(HashNodeField::ValueTag)]);
			if (node[static_cast<u32>(HashNodeField::KeyTag)] == static_cast<u8>(ValueTag::String)
				&& readLE32(node + static_cast<u32>(HashNodeField::KeyWord)) == key && tag != ValueTag::Nil) {
				SET_REGISTER_FAST(a, valueFromTag(tag, readLE32(node + static_cast<u32>(HashNodeField::ValueWord))));
				DISPATCH_NEXT();
			}
		}
	}
	TableLookupResult result;
	TableRecord(m_heap, tableIndexAddress(base)).resolveStringIndexCached(key, -1, result);
	if (valueIsTable(base) && result.extraVisits == 0u && result.slot >= 0) predicted = result.slot;
	if (result.status == TableLookupStatus::Resolved) {
		SET_REGISTER_FAST(a, result.value);
		DISPATCH_NEXT();
	}
	PUBLISH_SCALAR_FRONTIER();
	if (finishTableRead(FRAME, a, base, valueString(key), result)) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SETFIELD) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticExecutionProfile.interpreterOpcodes.setfield;
#endif
	const Value base = REG(decoded->a);
	const StringId key = asStringId(IMAGE.constPool.get(static_cast<size_t>(decoded->b)));
	const Value value = readRK(IMAGE, FRAME.registers, decoded->c);
	int& predicted = TABLE_CACHE_SLOT();
	if (valueIsTable(base) && !isNil(value)) {
		u8* ram = m_memory.ramData();
		const u8* header = ram + (valuePayload(base) & RAM_RECORD_WORD_MASK);
		if (static_cast<u32>(predicted) < readLE32(header + static_cast<u32>(TableHeader::Hash))) {
			const u32 offset = (readLE32(header + static_cast<u32>(TableHeader::HashStorage)) & RAM_RECORD_WORD_MASK)
				+ (static_cast<u32>(predicted) << HASH_NODE_SHIFT);
			u8* node = ram + offset;
			if (node[static_cast<u32>(HashNodeField::KeyTag)] == static_cast<u8>(ValueTag::String)
				&& readLE32(node + static_cast<u32>(HashNodeField::KeyWord)) == key
				&& node[static_cast<u32>(HashNodeField::ValueTag)] != static_cast<u8>(ValueTag::Nil)) {
				const auto phase = m_heap.phase();
				if (phase >= GcPhase::Mark && phase <= GcPhase::Atomic) m_heap.writeTableValue(valuePayload(base), value);
				writeLE32(node + static_cast<u32>(HashNodeField::ValueWord), valuePayload(value));
				node[static_cast<u32>(HashNodeField::ValueTag)] = static_cast<u8>(valueTag(value));
				auto& watches = m_memory.ramWriteWatches();
				if (watches.historyEpoch() & 1u) watches.consumeHistoryWrites(offset + static_cast<u32>(HashNodeField::ValueWord), 6u);
				DISPATCH_NEXT();
			}
		}
	}
	const u8 extraHashSlots = instructionFieldExtraHashSlots(decodedPage->sourceWords[pageOffset], decoded->width);
	PUBLISH_SCALAR_FRONTIER();
	if (storeTableFieldIndexCached(FRAME, predicted, base, key, value, extraHashSlots)) {
		if (allocationParked()) return RunResult::ParkedAllocation;
		DISPATCH_CONTINUE();
	}
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(HALT) {
	PUBLISH_SCALAR_FRONTIER();
	haltUntilIrq();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(GETT) {
	const int a = decoded->a;
	const int b = decoded->b;
	const int rkC = decoded->c;
	const Value tableValue = REG(b);
	const Value& key = readRK(IMAGE, FRAME.registers, rkC);
	i32 integerKey;
	if (valueIsTable(tableValue) && valueToInteger(key, integerKey)) {
		const TableRecord table(m_heap, valuePayload(tableValue));
		Value value;
		if (table.getIntegerArrayKey(integerKey, value)) {
			SET_REGISTER_FAST(a, value);
			DISPATCH_NEXT();
		}
	}
	if (tableKeyIsGcIdentity(valueTag(key)) && valueIsTable(tableValue)) {
		const TableRecord table(m_heap, valuePayload(tableValue));
		const Value own = table.getHash(key);
		if (!isNil(own) || !table.metatableAddress()) {
			SET_REGISTER_FAST(a, own);
			DISPATCH_NEXT();
		}
	}
	PUBLISH_SCALAR_FRONTIER();
	if (valueIsString(key)) {
		TableLookupResult result;
		int& predicted = TABLE_CACHE_SLOT();
		TableRecord(m_heap, tableIndexAddress(tableValue)).resolveStringIndexCached(asStringId(key), predicted, result);
		if (valueIsTable(tableValue) && result.extraVisits == 0u && result.slot >= 0) predicted = result.slot;
		if (finishTableRead(FRAME, a, tableValue, key, result)) DISPATCH_CONTINUE();
	} else if (loadTableIndex(FRAME, a, tableValue, key)) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SETT) {
	const int a = decoded->a;
	const int rkB = decoded->b;
	const int rkC = decoded->c;
	const Value tableValue = REG(a);
	const Value& key = readRK(IMAGE, FRAME.registers, rkB);
	const Value& value = readRK(IMAGE, FRAME.registers, rkC);
	i32 integerKey;
	if (valueIsTable(tableValue)
		&& valueToInteger(key, integerKey)
		&& TableRecord(m_heap, valuePayload(tableValue)).tryAssignIntegerArrayKey(integerKey, value)) {
		DISPATCH_NEXT();
	}
	if (tableKeyIsGcIdentity(valueTag(key)) && valueIsTable(tableValue)
		&& TableRecord(m_heap, valuePayload(tableValue)).tryAssignIdentity(key, value)) {
		DISPATCH_NEXT();
	}
	PUBLISH_SCALAR_FRONTIER();
	const bool changedFrame = valueIsString(key)
		? storeTableFieldIndexCached(FRAME, TABLE_CACHE_SLOT(), tableValue, asStringId(key), value, 0)
		: storeTableIndex(FRAME, tableValue, key, value);
	if (changedFrame) {
		if (allocationParked()) return RunResult::ParkedAllocation;
		DISPATCH_CONTINUE();
	}
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SETLIST) {
	PUBLISH_SCALAR_FRONTIER();
	executeSetList(FRAME, decoded->a, decoded->bx());
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(NEWT) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticExecutionProfile.interpreterOpcodes.newt;
#endif
	const int a = decoded->a;
	const int b = decoded->b;
	const int c = decoded->c;
	PUBLISH_SCALAR_FRONTIER();
	const u32 table = reserveNewTable(FRAME, a, b, c);
	if (!table) return RunResult::ParkedAllocation;
	RESUME_SCALAR_FRONTIER();
	SET_REGISTER_FAST(a, valueTable(table));
	DISPATCH_NEXT();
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

DISPATCH_LABEL(CONCAT) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticExecutionProfile.interpreterOpcodes.concat;
#endif
	PUBLISH_SCALAR_FRONTIER();
	if (executeConcat(FRAME, decoded->a, decoded->b, decoded->c)) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(CONCATN) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticExecutionProfile.interpreterOpcodes.concatn;
#endif
	PUBLISH_SCALAR_FRONTIER();
	if (executeConcatRange(FRAME, decoded->a, decoded->b, decoded->c)) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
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

DISPATCH_LABEL(LEN) {
	PUBLISH_SCALAR_FRONTIER();
	if (executeLength(FRAME, decoded->a, REG(decoded->b))) DISPATCH_CONTINUE();
	RESUME_SCALAR_FRONTIER();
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

#define DISPATCH_COMPARISON(name, test) \
	DISPATCH_LABEL(name) { \
		const Value operands[]{readRK(IMAGE, FRAME.registers, decoded->b), readRK(IMAGE, FRAME.registers, decoded->c)}; \
		const auto predicate = test; \
		if (predicate == DEFERRED_COMPARISON) { \
			PUBLISH_SCALAR_FRONTIER(); \
			executeDeferredComparison(FRAME, OpCode::name, decoded->a != 0, operands); \
			DISPATCH_CONTINUE(); \
		} \
		if (predicate != (decoded->a != 0)) { DISPATCH_SKIP_NEXT(); } \
		COMPARISON_FALLTHROUGH(); \
		DISPATCH_NEXT(); \
	}

DISPATCH_COMPARISON(EQ, testValueEquality(operands, m_memory.ramData()))
DISPATCH_COMPARISON(LT, testValueOrder<OpCode::LT>(operands, m_stringPool))
DISPATCH_COMPARISON(LE, testValueOrder<OpCode::LE>(operands, m_stringPool))

#undef DISPATCH_COMPARISON

DISPATCH_LABEL(MFC0) {
	const int a = decoded->a;
	const int b = decoded->b;
	if (isUserMode()) {
		PUBLISH_SCALAR_FRONTIER();
		enterSynchronousException(FRAME, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		DISPATCH_CONTINUE();
	}
	if (!cop0FieldImplemented(b)) { PUBLISH_SCALAR_FRONTIER(); hardHalt(); DISPATCH_CONTINUE(); }
	if (static_cast<size_t>(a) >= FRAME.registers.size()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const u32 value = b == COP0_EXEC ? 0u : m_cop0Words[b];
	SET_REGISTER_FAST(a, valueInteger(static_cast<i32>(value)));
	PUBLISH_SCALAR_FRONTIER();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(MTC0) {
	PUBLISH_SCALAR_FRONTIER();
	executeControlWrite(FRAME,decoded->a,decoded->b);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(JMP) {
	if (decoded->a != 0) {
		const u32 level = FRAME.stackBase() + decoded->a - 1u;
		FRAME.thread->closeUpvalues(level);
		const int closing = FRAME.thread->closingIndex(decoded->a - 1u);
		if (closing >= 0) {
			SET_NEXT_PC(decoded->bx());
			PUBLISH_SCALAR_FRONTIER();
			closeJump(FRAME, closing, decoded->a - 1u);
			DISPATCH_CONTINUE();
		}
	}
	SET_NEXT_PC(decoded->bx());
	DISPATCH_NEXT();
}

DISPATCH_LABEL(FORPREP) {
	if (!prepareNumericFor(FRAME.registers, decoded->a, m_stringPool)) { SET_NEXT_PC(decoded->bx()); }
	DISPATCH_NEXT();
}
DISPATCH_LABEL(FORLOOP) {
	const auto next = nextNumericFor(FRAME.registers, decoded->a);
	if (!isNil(next)) { FRAME.registers.set(decoded->a, next); SET_NEXT_PC(decoded->bx()); }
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

DISPATCH_LABEL(CLOSURE) {
	PUBLISH_SCALAR_FRONTIER();
	executeClosure(FRAME, decoded->a, decoded->bx(), decoded->c);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(GETUP) {
	const int a = decoded->a;
	const int b = decoded->b;
	const u32 closure = FRAME.closureAddress();
	if (static_cast<u32>(b) >= ClosureRecord::captureCount(m_memory, closure)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const u32 address = ClosureRecord::captureAddress(m_memory, closure, static_cast<u32>(b));
	SET_REGISTER_FAST(a, Upvalue::load(m_memory, address));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(SETUP) {
	const int a = decoded->a;
	const int b = decoded->b;
	const u32 closure = FRAME.closureAddress();
	if (static_cast<u32>(b) >= ClosureRecord::captureCount(m_memory, closure)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const u32 address = ClosureRecord::captureAddress(m_memory, closure, static_cast<u32>(b));
	Upvalue::store(m_heap, address, REG(a));
	DISPATCH_NEXT();
}

DISPATCH_LABEL(VARARG) {
	PUBLISH_SCALAR_FRONTIER();
	executeVararg(FRAME, decoded->a, decodeValueCount(decoded->b, -1));
	RESUME_SCALAR_FRONTIER();
	DISPATCH_NEXT();
}

DISPATCH_LABEL(CALL) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	++m_diagnosticExecutionProfile.interpreterOpcodes.call;
#endif
	PUBLISH_SCALAR_FRONTIER();
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if constexpr (!Instrumented) {
		if (decoded->b != 0 && decoded->nativeCallTarget() == DecodedInstruction::CALL_TARGET_UNSEEN
			&& decodedPage->mapping.cacheable && !decodedPage->mapping.writeWatch.groups
			&& Blua32RomFunctionDirectory::ownsAddress(FRAME.executionImage->executionDomainId, pc))
			observeNativeCallTarget(FRAME, *decodedPage, pc);
	}
#endif
	if (executeCall(FRAME, decoded->a, decodeValueCount(decoded->b, -1), decodeValueCount(decoded->c, -1))) {
		DISPATCH_REBIND_FRAME();
	}
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(RET) {
	PUBLISH_SCALAR_FRONTIER();
	if (executeReturn(FRAME, decoded->a, decodeValueCount(decoded->b, -1))) {
		DISPATCH_REBIND_FRAME();
	}
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(LOAD_MEM_D) {
	PUBLISH_SCALAR_FRONTIER();
	if (decoded->c == static_cast<u8>(MemoryAccessKind::F64LE)) instructionBudgetRemaining -= F64_ACCESS_EXTRA_CYCLES;
	const u32 address = wordOperand(REG(decoded->b)) + (decoded->bx() << 2u);
	executeMemoryLoad(FRAME, decoded->a, static_cast<MemoryAccessKind>(decoded->c), address);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(STORE_MEM_D) {
	PUBLISH_SCALAR_FRONTIER();
	if (decoded->c == static_cast<u8>(MemoryAccessKind::F64LE)) instructionBudgetRemaining -= F64_ACCESS_EXTRA_CYCLES;
	const u32 address = wordOperand(REG(decoded->b)) + (decoded->bx() << 2u);
	if (!executeMemoryStore(FRAME, decoded->a, static_cast<MemoryAccessKind>(decoded->c), address)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(LOAD_MEM) {
	PUBLISH_SCALAR_FRONTIER();
	if (decoded->c == static_cast<u8>(MemoryAccessKind::F64LE)) instructionBudgetRemaining -= F64_ACCESS_EXTRA_CYCLES;
	const u32 address = wordOperand(readRK(IMAGE, FRAME.registers, decoded->b));
	executeMemoryLoad(FRAME, decoded->a, static_cast<MemoryAccessKind>(decoded->c), address);
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(STORE_MEM) {
	PUBLISH_SCALAR_FRONTIER();
	if (decoded->c == static_cast<u8>(MemoryAccessKind::F64LE)) instructionBudgetRemaining -= F64_ACCESS_EXTRA_CYCLES;
	const u32 address = wordOperand(readRK(IMAGE, FRAME.registers, decoded->b));
	if (!executeMemoryStore(FRAME, decoded->a, static_cast<MemoryAccessKind>(decoded->c), address)) DISPATCH_BLOCKED();
	DISPATCH_CONTINUE();
}

DISPATCH_LABEL(STORE_MEM_WORDS) {
	PUBLISH_SCALAR_FRONTIER();
	const u32 address = wordOperand(readRK(IMAGE, FRAME.registers, decoded->b));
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
	const u32 constantIndex = wordOperand(REG(b));
	if (constantIndex >= IMAGE.constPool.size()) {
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	}
	SET_REGISTER_FAST(a, IMAGE.constPool.get(constantIndex));
	DISPATCH_NEXT();
}
