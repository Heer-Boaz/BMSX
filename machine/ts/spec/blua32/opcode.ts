// KBOOL A,B writes (B != 0). SETLIST A,Bx copies A+1..top-1 into table A
// at zero-based array offset Bx, then closes the open results at top = A+1.
// ISNEXT A,sBx seeds A+2 and branches only for (builtin next, table, nil).
// ITERN A,B,C advances that cursor and skips the next instruction after placing C results at B.
export const enum OpCode {
	WIDE,
	MOV,
	LOADK,
	LOADNIL,
	LOAD_MEM_D,
	TBC,
	KBOOL,
	SETLIST,
	K0,
	K1,
	ITERN,
	KSMI,
	STORE_MEM_D,
	ISNEXT,
	GETT,
	SETT,
	NEWT,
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
	CONCAT,
	CONCATN,
	UNM,
	NOT,
	LEN,
	BNOT,
	EQ,
	LT,
	LE,
	MFC0,
	MTC0,
	JMP,
	JMPIF,
	JMPIFNOT,
	CLOSURE,
	GETUP,
	SETUP,
	VARARG,
	CALL,
	RET,
	LOAD_MEM,
	STORE_MEM,
	STORE_MEM_WORDS,
	RFE,
	LOADKR,
	FORPREP,
	FORLOOP,
	GETGL,
	SETGL,
	GETI,
	SETI,
	GETFIELD,
	SETFIELD,
	SELF,
	HALT,
}

export const OPCODE_COUNT = 64;

// These AsBx operands name an instruction relative to the successor PC.
export function opcodeHasBranchTarget(op: OpCode): boolean {
	return op === OpCode.JMP || op === OpCode.JMPIF || op === OpCode.JMPIFNOT
		|| op === OpCode.ISNEXT || op === OpCode.FORPREP || op === OpCode.FORLOOP;
}

export const encodeFixedValueCount = (count: number): number => count + 1;

export const decodeValueCount = (operand: number, openCount: number): number =>
	operand === 0 ? openCount : operand - 1;

// The base prices include a uniform cycle allowance for instruction supply.
// WIDE is a prefix, not a separately executed instruction.
export const BASE_CYCLES = new Uint8Array([
	0, 2, 2, 2, 3, 2, 2, 8,
	2, 2, 8, 2, 3, 2, 16, 16,
	24, 2, 2, 2, 32, 34, 33, 128,
	2, 2, 2, 2, 2, 2, 3, 2,
	2, 3, 2, 2, 2, 2, 2, 2,
	2, 2, 2, 8, 3, 4, 3, 32,
	16, 3, 3, 3, 2, 2, 4, 2,
	3, 4, 8, 8, 16, 16, 17, 2,
]);

export const OPCODE_USES_BX = new Uint8Array([
	0, 0, 1, 0, 0, 0, 0, 1,
	0, 0, 0, 1, 0, 1, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	1, 1, 1, 1, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 0, 1, 1,
	1, 1, 0, 0, 0, 0, 0, 0,
]);

export const OPCODE_USES_DISP = new Uint8Array([
	0, 0, 0, 0, 1, 0, 0, 0,
	0, 0, 0, 0, 1, 0, 0, 0,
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
	0, 0, 0, 0, 0, 0, 2, 3,
	0, 3, 3, 3, 3, 3, 3, 3,
	3, 3, 3, 3, 3, 3, 0, 0,
	0, 0, 0, 3, 3, 3, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0,
	0, 1, 1, 1, 0, 0, 0, 0,
	0, 0, 0, 2, 0, 2, 0, 0,
]);

// Scalar register operands only; register/count ranges are interpreted by their operation.
export const REGISTER_OPERAND_A = 1;
export const REGISTER_OPERAND_B = 2;
export const REGISTER_OPERAND_C = 4;
export const OPCODE_SCALAR_REGISTER_READS = new Uint8Array([
	0, 2, 0, 0, 2, 1, 0, 1,
	0, 0, 0, 0, 3, 1, 6, 7,
	0, 6, 6, 6, 6, 6, 6, 6,
	6, 6, 6, 6, 6, 6, 0, 2,
	2, 2, 2, 6, 6, 6, 0, 1,
	0, 1, 1, 0, 0, 1, 0, 1,
	0, 2, 3, 2, 0, 2, 0, 0,
	0, 1, 2, 5, 2, 5, 2, 0,
]);
export const OPCODE_WRITES_REGISTER_A = new Uint8Array([
	0, 1, 1, 0, 1, 0, 1, 0,
	1, 1, 0, 1, 0, 0, 1, 0,
	1, 1, 1, 1, 1, 1, 1, 1,
	1, 1, 1, 1, 1, 1, 1, 1,
	1, 1, 1, 0, 0, 0, 1, 0,
	0, 0, 0, 1, 1, 0, 0, 0,
	0, 1, 0, 0, 0, 1, 0, 0,
	1, 0, 1, 0, 1, 0, 1, 0,
]);
