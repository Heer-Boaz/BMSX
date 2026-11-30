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
	LOAD_PAIR,
	STORE_PAIR,
	JREG,
	ADD,
	SUB,
	MUL,
	RESERVED_14,
	MOD,
	FLOORDIV,
	FDIV,
	BAND,
	BOR,
	BXOR,
	SHL,
	SHR,
	RESERVED_1D,
	SVC,
	RESERVED_1F,
	RESERVED_20,
	RESERVED_21,
	BNOT,
	RESERVED_23,
	RESERVED_24,
	RESERVED_25,
	MFC0,
	MTC0,
	JMP,
	RESERVED_29,
	RESERVED_2A,
	JAL,
	LTU,
	LEU,
	IEQ,
	ILT,
	ILE,
	LOAD_MEM,
	STORE_MEM,
	STORE_MEM_WORDS,
	RFE,
	LOADKR,
	FADD,
	FSUB,
	FMUL,
	FNEG,
	ITOF,
	FTOI,
	FEQ,
	FLT,
	FLE,
	HALT,
}

export function isReservedOpcode(op: OpCode): boolean {
	return op === OpCode.RESERVED_14 || op === OpCode.RESERVED_0A || op === OpCode.RESERVED_1D || op === OpCode.RESERVED_1F || op === OpCode.RESERVED_20 || op === OpCode.RESERVED_21 || op === OpCode.RESERVED_23 || op === OpCode.RESERVED_24 || op === OpCode.RESERVED_25 || op === OpCode.RESERVED_29 || op === OpCode.RESERVED_2A;
}

export function opcodeCanSkip(op: OpCode): boolean {
	return (op >= OpCode.LTU && op <= OpCode.ILE)
		|| (op >= OpCode.FEQ && op <= OpCode.FLE);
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
	2, 2, 2, 2, 3, 3, 5, 5,
	2, 2, 2, 2, 2, 34, 33, 32,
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
	1, 0, 0, 1, 0, 0, 0, 0,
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
	0, 0, 0, 0, 0, 0, 1, 1,
	0, 3, 3, 3, 0, 3, 3, 3,
	3, 3, 3, 3, 3, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 3, 3, 3, 3,
	3, 1, 1, 1, 0, 0, 3, 3,
	3, 0, 0, 0, 3, 3, 3, 0,
]);

// Scalar register operands only; register/count ranges are interpreted by their operation.
export const REGISTER_OPERAND_A = 1;
export const REGISTER_OPERAND_B = 2;
export const REGISTER_OPERAND_C = 4;
export const OPCODE_SCALAR_REGISTER_READS = new Uint8Array([
	0, 2, 0, 0, 2, 0, 0, 0,
	0, 0, 0, 0, 3, 2, 2, 2,
	1, 6, 6, 6, 0, 6, 6, 6,
	6, 6, 6, 6, 6, 0, 1, 0,
	0, 0, 2, 0, 0, 0, 0, 1,
	0, 0, 0, 0, 6, 6, 6, 6,
	6, 2, 3, 2, 0, 2, 6, 6,
	6, 2, 2, 2, 6, 6, 6, 0,
]);
export const OPCODE_WRITES_REGISTER_A = new Uint8Array([
	0, 1, 1, 0, 1, 1, 1, 1,
	1, 1, 0, 1, 0, 0, 1, 0,
	0, 1, 1, 1, 0, 1, 1, 1,
	1, 1, 1, 1, 1, 0, 0, 0,
	0, 0, 1, 0, 0, 0, 1, 0,
	0, 0, 0, 1, 0, 0, 0, 0,
	0, 1, 0, 0, 0, 1, 1, 1,
	1, 1, 1, 1, 0, 0, 0, 0,
]);
