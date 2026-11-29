export const enum OpCode {
	WIDE,
	MOV,
	LOADK,
	LOADNIL,
	LOAD_MEM_D,
	KNIL,
	KFALSE,
	KTRUE,
	K0,
	K1,
	RESERVED_0A,
	KSMI,
	STORE_MEM_D,
	STORE_MEM_WORDS_D,
	RESERVED_0E,
	RESERVED_0F,
	JREG,
	ADD,
	SUB,
	MUL,
	DIV,
	MOD,
	FLOORDIV,
	POW,
	BAND,
	BOR,
	BXOR,
	SHL,
	SHR,
	RESERVED_1D,
	SVC,
	UNM,
	NOT,
	RESERVED_21,
	BNOT,
	EQ,
	LT,
	LE,
	MFC0,
	MTC0,
	JMP,
	JMPIF,
	JMPIFNOT,
	JAL,
	RESERVED_2C,
	RESERVED_2D,
	RESERVED_2E,
	RESERVED_2F,
	RESERVED_30,
	LOAD_MEM,
	STORE_MEM,
	STORE_MEM_WORDS,
	RFE,
	LOADKR,
	RESERVED_36,
	RESERVED_37,
	RESERVED_38,
	RESERVED_39,
	RESERVED_3A,
	RESERVED_3B,
	RESERVED_3C,
	RESERVED_3D,
	RESERVED_3E,
	HALT,
}

export function isReservedOpcode(op: OpCode): boolean {
	return (op >= OpCode.RESERVED_36 && op <= OpCode.RESERVED_39) || op === OpCode.RESERVED_0A || op === OpCode.RESERVED_1D || op === OpCode.RESERVED_21
		|| (op >= OpCode.RESERVED_0E && op <= OpCode.RESERVED_0F)
		|| (op >= OpCode.RESERVED_2C && op <= OpCode.RESERVED_30)
		|| (op >= OpCode.RESERVED_3A && op <= OpCode.RESERVED_3E);
}

export const OPCODE_COUNT = 64;

// Select the next Table-valued __index target and test its own mapping.
// This semantic traversal stage does not fetch another instruction.
export const TABLE_INDEX_VISIT_CYCLES = 8;
// One logical own-integer presence test; no instruction-supply allowance.

// The base prices include a uniform cycle allowance for instruction supply.
// WIDE is a prefix, not a separately executed instruction.
export const BASE_CYCLES = new Uint8Array([
	0, 2, 2, 2, 3, 2, 2, 2,
	2, 2, 2, 2, 3, 3, 2, 2,
	2, 2, 2, 2, 32, 34, 33, 128,
	2, 2, 2, 2, 2, 2, 2, 2,
	2, 2, 2, 2, 2, 2, 2, 2,
	2, 2, 2, 2, 2, 2, 2, 2,
	2, 3, 3, 3, 2, 2, 2, 2,
	2, 2, 2, 2, 2, 2, 2, 2,
]);

export const OPCODE_USES_BX = new Uint8Array([
	0, 0, 1, 0, 0, 0, 0, 0,
	0, 0, 0, 1, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	1, 1, 1, 1, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
]);

export const OPCODE_USES_DISP = new Uint8Array([
	0, 0, 0, 0, 1, 0, 0, 0,
	0, 0, 0, 0, 1, 1, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
]);

export const RK_OPERAND_B = 1;
export const RK_OPERAND_C = 2;
export const OPCODE_RK_OPERANDS = new Uint8Array([
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 3, 3, 3, 3, 3, 3, 3,
	3, 3, 3, 3, 3, 0, 0, 0,
	0, 0, 0, 3, 3, 3, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 1, 1, 1, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
]);

// Scalar register operands only; register/count ranges are interpreted by their operation.
export const REGISTER_OPERAND_A = 1;
export const REGISTER_OPERAND_B = 2;
export const REGISTER_OPERAND_C = 4;
export const OPCODE_SCALAR_REGISTER_READS = new Uint8Array([
	0, 2, 0, 0, 2, 0, 0, 0,
	0, 0, 0, 0, 3, 2, 0, 0,
	1, 6, 6, 6, 6, 6, 6, 6,
	6, 6, 6, 6, 6, 0, 1, 2,
	2, 0, 2, 6, 6, 6, 0, 1,
	0, 1, 1, 0, 0, 0, 0, 0,
	0, 2, 3, 2, 0, 2, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
]);
export const OPCODE_WRITES_REGISTER_A = new Uint8Array([
	0, 1, 1, 0, 1, 1, 1, 1,
	1, 1, 0, 1, 0, 0, 0, 0,
	0, 1, 1, 1, 1, 1, 1, 1,
	1, 1, 1, 1, 1, 0, 0, 1,
	1, 0, 1, 0, 0, 0, 1, 0,
	0, 0, 0, 1, 0, 0, 0, 0,
	0, 1, 0, 0, 0, 1, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
]);
