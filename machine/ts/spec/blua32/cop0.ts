export const COP0_BAD_ADDRESS = 8;
export const COP0_LUA_FAULT_REASON = 9;
export const COP0_STATUS = 12;
export const COP0_CAUSE = 13;
export const COP0_EPC = 14;
export const COP0_EXEC = 15;
export const COP0_CONTEXT = 16;
export const COP0_RAM_END = 17;
export const COP0_SYSTEM_VECTOR = 18;
export const COP0_PREVIOUS_ACTIVE = 19;
export const COP0_EXCEPTION_TARGET = 20;
export const COP0_IRQ_VECTOR = 21;
export const COP0_CURRENT = 22;
export const COP0_EVENT_CYCLES = 23;
export const COP0_TABLE_LOOKUP_KEY = 24;
export const COP0_TABLE_ASSIGN_KEY = 25;
export const COP0_TABLE_LENGTH_KEY = 26;
export const COP0_STRING_INDEX_TABLE = 27;
// Only the target control word carries a physical socket; execution PCs stay mapped addresses.
export const CPU_EXCEPTION_TARGET_SOCKET_SHIFT = 31;
export const CPU_EXCEPTION_TARGET_ADDRESS_MASK = 0x7fffffff;
export const CPU_INTERRUPT_STATE_HALT = 0x80000000;
export const CPU_INTERRUPT_STATE_WINDOW = 0x40000000;

export function cop0ReadAsZero(field: number): boolean { return field === COP0_EXEC || field === COP0_EXCEPTION_TARGET || field === COP0_IRQ_VECTOR; }
export function cop0UserReadable(field: number): boolean { return field === COP0_CURRENT || field === COP0_EVENT_CYCLES || field === COP0_RAM_END; }
export function cop0WriteRetiresControl(field: number): boolean {
	return field === COP0_STATUS || field === COP0_EXEC || field === COP0_CONTEXT
		|| field === COP0_RAM_END || field === COP0_SYSTEM_VECTOR || field === COP0_EXCEPTION_TARGET
		|| field === COP0_IRQ_VECTOR || field === COP0_CURRENT
		|| (field >= COP0_TABLE_LOOKUP_KEY && field <= COP0_STRING_INDEX_TABLE);
}

const cop0Fields = (1 << COP0_BAD_ADDRESS) | (1 << COP0_LUA_FAULT_REASON)
	| (1 << COP0_STATUS) | (1 << COP0_CAUSE) | (1 << COP0_EPC) | (1 << COP0_EXEC) | (1 << COP0_CONTEXT) | (1 << COP0_RAM_END) | (1 << COP0_SYSTEM_VECTOR) | (1 << COP0_PREVIOUS_ACTIVE) | (1 << COP0_EXCEPTION_TARGET) | (1 << COP0_IRQ_VECTOR) | (1 << COP0_CURRENT) | (1 << COP0_EVENT_CYCLES)
	| (1 << COP0_TABLE_LOOKUP_KEY) | (1 << COP0_TABLE_ASSIGN_KEY) | (1 << COP0_TABLE_LENGTH_KEY) | (1 << COP0_STRING_INDEX_TABLE);

export function cop0FieldImplemented(field: number): boolean {
	return field >= 0 && field <= COP0_STRING_INDEX_TABLE && ((cop0Fields >>> field) & 1) !== 0;
}

export const CPU_STATUS_INTERRUPT_ENABLE_CURRENT = 1 << 0;
export const CPU_STATUS_USER_MODE_CURRENT = 1 << 1;
export const CPU_STATUS_MODE_STACK_MASK = 0x3f;
export const CPU_STATUS_RFE_RESTORE_MASK = 0x0f;
export const CPU_STATUS_INHIBIT_RESET = 1 << 8;

export const CPU_STATUS_SYSTEM_ENTRY = CPU_STATUS_INTERRUPT_ENABLE_CURRENT;
export const CPU_STATUS_CART_ENTRY = CPU_STATUS_INTERRUPT_ENABLE_CURRENT | CPU_STATUS_USER_MODE_CURRENT;

export const CPU_CAUSE_IRQ = 1 << 10;
export const CPU_CAUSE_NMI = 1 << 16;
export const CPU_CAUSE_CODE_MASK = 0x7c;
export const CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD = 4 << 2;
export const CPU_CAUSE_CODE_ADDRESS_ERROR_STORE = 5 << 2;
export const CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR = 6 << 2;
export const CPU_CAUSE_CODE_DATA_BUS_ERROR = 7 << 2;
export const CPU_CAUSE_CODE_SYSCALL = 8 << 2;
export const CPU_CAUSE_CODE_RESERVED_INSTRUCTION = 10 << 2;
export const CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE = 11 << 2;
export const CPU_CAUSE_CODE_TRAP = 13 << 2;
export const CPU_CAUSE_CODE_REGISTER_WINDOW = 14 << 2;
export const CPU_CAUSE_CODE_REFERENCE_STORE = 15 << 2;
export const CPU_CAUSE_CODE_STORAGE_WINDOW = 16 << 2;

export const LUA_FAULT_REASON_UNKNOWN = 0;
export const LUA_FAULT_REASON_CALL_NON_FUNCTION = 1;
export const LUA_FAULT_REASON_INDEX_NON_TABLE = 2;
export const LUA_FAULT_REASON_ASSIGN_NON_TABLE = 3;
export const LUA_FAULT_REASON_INDEX_NIL = 4;
export const LUA_FAULT_REASON_METATABLE_LOOP = 5;
export const LUA_FAULT_REASON_ITERATE_NON_TABLE = 6;
export const LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION = 7;
export const LUA_FAULT_REASON_EXPLICIT_ERROR = 8;
export const LUA_FAULT_REASON_OUT_OF_MEMORY = 9;
export const LUA_FAULT_REASON_INVALID_ARGUMENT = 10;
export const LUA_FAULT_REASON_INVALID_NEXT_KEY = 11;
export const LUA_FAULT_REASON_INDEX_NAN = 12;
