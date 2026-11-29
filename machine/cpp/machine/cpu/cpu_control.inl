// Privilege is sampled before the source window.
inline void CPU::executeControlWrite(int source, int field) {
	if (isUserMode()) {
		enterSynchronousException(CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		return;
	}
	if (static_cast<size_t>(source) >= m_registers.size()) { faultRegisterExtent(source + 1); return; }
	const u32 value = m_registers.payload(source);
	switch (field) {
	case COP0_STATUS: {
		const u32 previous = m_cop0Words[COP0_STATUS];
		m_cop0Words[COP0_STATUS] = value;
		if ((previous & ~value & CPU_STATUS_INHIBIT_RESET) != 0u && m_systemResetInput) requestYield();
		break;
	}
	case COP0_XBACKING:
	case COP0_XCAPACITY:
		if (m_activeExecutionDomainId != SYSTEM_EXECUTION_DOMAIN_ID || m_currentInstructionPc - SYSTEM_ROM_BASE >= SYSTEM_ROM_SIZE) {
			enterSynchronousException(CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
			return;
		}
		m_cop0Words[field] = value;
		return;
	case COP0_EBASIS:
	case COP0_EBACKING:
	case COP0_ECAPACITY:
	case COP0_EDOMAIN:
	case COP0_EPC:
	case COP0_STRING_INDEX_TABLE:
		m_cop0Words[field] = value;
		break;
	case COP0_RAM_END:
		selectRamEnd(value);
		return;
	case COP0_SYSTEM_VECTOR:
	case COP0_IRQ_VECTOR:
		installSystemVector(value, field);
		return;
	case COP0_WINDOW_REQUEST:
	case COP0_SVC_OPERANDS:
	case COP0_EVENT_CYCLES:
	case COP0_BAD_ADDRESS:
	case COP0_CAUSE:
		break;
	default:
		hardHalt();
		break;
	}
}
