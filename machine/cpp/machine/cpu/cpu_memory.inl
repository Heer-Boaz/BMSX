// Shared bus-visible scalar transfers. Generated bodies leave for the stable
// dispatcher: a device access can fault, block or retire its executing source.

inline RamAperture CPU::dataAperture(u32 address, u32 bytes) const {
	// Even the widest encoded STORE_MEM_WORDS cannot wrap an end address
	// below this aperture. Keep the overlap test in a single machine word.
	static_assert(CPU_FIXED_VALUE_END <= UINT32_MAX - MAX_EXT_REGISTER_BC * sizeof(u32));
	if (address < CPU_FIXED_VALUE_END && address + bytes > CPU_EXCEPTION_VALUE_ADDRESS
		&& supervisorSystemInstruction())
		return RamAperture::SystemData;
	return RamAperture::CpuData;
}

inline void CPU::executeMemoryLoad(int destination, MemoryAccessKind kind, u32 address) {
	if ((address & MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[static_cast<size_t>(kind)]) != 0u) {
		enterSynchronousAddressException(CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, address);
		return;
	}
	const auto aperture = dataAperture(address, MEMORY_ACCESS_KIND_BYTE_SIZES[static_cast<size_t>(kind)]);
	if (kind == MemoryAccessKind::Value) {
		const auto* slot = m_memory.readMappedValue(address, aperture);
		if (!slot) {
			enterSynchronousException(CPU_CAUSE_CODE_DATA_BUS_ERROR);
			return;
		}
		m_registers.setEncoded(destination, static_cast<ValueTag>(slot[VALUE_MEMORY_TAG_OFFSET]), readLE32(slot));
		return;
	}
	const u32 faultSequence = m_memory.readBusFaultSequence();
	u32 payload;
	auto tag = ValueTag::Integer;
	switch (kind) {
		case MemoryAccessKind::Word: payload = m_memory.readMappedWord(address, aperture); break;
		case MemoryAccessKind::U8: payload = m_memory.readMappedU8(address, aperture); break;
		case MemoryAccessKind::U16LE: payload = m_memory.readMappedU16LE(address, aperture); break;
		case MemoryAccessKind::U32LE: payload = m_memory.readMappedU32LE(address, BUS_FAULT_ACCESS_READ | BUS_FAULT_ACCESS_U32, aperture); break;
		case MemoryAccessKind::F32LE: tag = ValueTag::Float; payload = m_memory.readMappedU32LE(address, BUS_FAULT_ACCESS_READ | BUS_FAULT_ACCESS_U32, aperture); break;
		case MemoryAccessKind::F64LE: tag = ValueTag::Float; payload = luaFloatResultBits(static_cast<float>(m_memory.readMappedF64LE(address, aperture))); break;
		default: BMSX_UNREACHABLE();
	}
	if (m_memory.readBusFaultSequence() != faultSequence) {
		enterSynchronousException(CPU_CAUSE_CODE_DATA_BUS_ERROR);
		return;
	}
	m_registers.setEncoded(destination, tag, payload);
}

inline bool CPU::executeMemoryStore(int source, MemoryAccessKind kind, u32 address) {
	if ((address & MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[static_cast<size_t>(kind)]) != 0u) {
		enterSynchronousAddressException(CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, address);
		return true;
	}
	if (kind == MemoryAccessKind::Value) {
		const Value value = m_registers.get(source);
		if (!m_memory.writeMappedValue(address, valuePayload(value), static_cast<u8>(valueTag(value)), dataAperture(address, VALUE_MEMORY_SIZE)))
			enterSynchronousException(CPU_CAUSE_CODE_DATA_BUS_ERROR);
		return true;
	}
	return continueMemoryStore(source, kind, address);
}

inline bool CPU::continueMemoryStore(int source, MemoryAccessKind kind, u32 address) {
	if (!m_memory.mappedWriteReady(address)) {
		m_pendingMemory = {PendingMemoryKind::Store, m_currentInstructionPc, m_pc, address, kind, source, 0};
		blockMappedWrite(address);
		return false;
	}
	if (static_cast<size_t>(source) >= m_registers.size()) { faultRegisterExtent(source + 1); return true; }
	const u32 faultSequence = m_memory.readBusFaultSequence();
	const auto aperture = dataAperture(address, MEMORY_ACCESS_KIND_BYTE_SIZES[static_cast<size_t>(kind)]);
	switch (kind) {
		case MemoryAccessKind::Word: m_memory.writeMappedWord(address, m_registers.payload(source), aperture); break;
		case MemoryAccessKind::U8: m_memory.writeMappedU8(address, static_cast<u8>(m_registers.payload(source)), aperture); break;
		case MemoryAccessKind::U16LE: m_memory.writeMappedU16LE(address, m_registers.payload(source), aperture); break;
		case MemoryAccessKind::U32LE: m_memory.writeMappedU32LE(address, m_registers.payload(source), BUS_FAULT_ACCESS_WRITE | BUS_FAULT_ACCESS_U32, aperture); break;
		case MemoryAccessKind::F32LE: {
			const Value value = m_registers.get(source);
			if (!valueIsNumber(value)) throw OperandTrap{};
			m_memory.writeMappedU32LE(address, valueIsFloat(value) ? valuePayload(value) : numberToF32Bits(static_cast<float>(asInteger(value))),
				BUS_FAULT_ACCESS_WRITE | BUS_FAULT_ACCESS_U32, aperture); break;
		}
		case MemoryAccessKind::F64LE: {
			const Value value = m_registers.get(source);
			if (!valueIsNumber(value)) throw OperandTrap{};
			m_memory.writeMappedF64LE(address, valueIsInteger(value) ? static_cast<double>(asInteger(value)) : static_cast<double>(asFloat(value)), aperture); break;
		}
		case MemoryAccessKind::Value: BMSX_UNREACHABLE(); // Tagged stores never wait on a bus device.
	}
	if (m_memory.readBusFaultSequence() != faultSequence) {
		enterSynchronousException(CPU_CAUSE_CODE_DATA_BUS_ERROR);
	}
	return true;
}

inline bool CPU::executeWordStores(u32 address, int source, int count) {
	if ((address & MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[static_cast<size_t>(MemoryAccessKind::Word)]) != 0u) {
		enterSynchronousAddressException(CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, address);
		return true;
	}
	return continueWordStores(address, source, count);
}

inline bool CPU::continueWordStores(u32 address, int source, int count) {
	const u32 blockedAddress = m_memory.firstBlockedMappedWordWrite(address, count);
	if (blockedAddress != NO_BLOCKED_MAPPED_WRITE) {
		m_pendingMemory = {PendingMemoryKind::WordStores, m_currentInstructionPc, m_pc, address, MemoryAccessKind::Word, source, count};
		blockMappedWrite(blockedAddress);
		return false;
	}
	if (count != 0 && static_cast<size_t>(source + count) > m_registers.size()) {
		faultRegisterExtent(source + count);
		return true;
	}
	instructionBudgetRemaining -= count;
	const u32 faultSequence = m_memory.readBusFaultSequence();
	const auto aperture = dataAperture(address, count * sizeof(u32));
	for (int offset = 0; offset < count; ++offset) {
		m_memory.writeMappedWord(address, m_registers.payload(source + offset), aperture);
		if (m_memory.readBusFaultSequence() != faultSequence) {
			enterSynchronousException(CPU_CAUSE_CODE_DATA_BUS_ERROR);
			return true;
		}
		address += 4u;
	}
	return true;
}

inline void CPU::resumePendingMemoryOperation() {
	const PendingMemoryOperation operation = m_pendingMemory;
	m_pendingMemory.kind = PendingMemoryKind::None;
	m_currentInstructionPc = operation.instructionPc;
	m_pc = operation.nextPc;
	if (operation.kind == PendingMemoryKind::Store) {
		continueMemoryStore(operation.registerIndex, operation.accessKind, operation.address);
	} else {
		continueWordStores(operation.address, operation.registerIndex, operation.wordCount);
	}
}
