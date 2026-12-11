// KBOOL A,B writes (B != 0). SETLIST A,Bx copies A+1..top-1 into table A
// at zero-based array offset Bx, then closes the open results at top = A+1.
// ISNEXT A,sBx seeds A+2 and branches only for (builtin next, table, nil).
// ITERN A,B,C advances that cursor and skips the next instruction after placing C results at B.
// ERRNNIL A faults unless A is nil: a global declaration's initialization
// meets a defined global (Lua 5.5 OP_ERRNNIL).
export const enum ValueMoveKind { Copy = 0, FloatBits = 1, FloatFromBits = 2 }

// Semantic operations: the compiler IR and the native compiler's operand model.
// Decoded value references name a register when nonnegative and a constant
// -1-x when negative. bytecode.ts owns the executable encoding.
export const enum OpCode {
	MOV,
	LOADK,
	LOADNIL,
	LOAD_MEM_D,
	TBC,
	KBOOL,
	SETLIST,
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
	TDUP,
	ERRNNIL,
}

export const OPCODE_COUNT = 61;

// These AsBx operands name an instruction relative to the successor PC.
export function opcodeHasBranchTarget(op: OpCode): boolean {
	return op === OpCode.JMP || op === OpCode.JMPIF || op === OpCode.JMPIFNOT
		|| op === OpCode.ISNEXT || op === OpCode.FORPREP || op === OpCode.FORLOOP;
}

export const encodeFixedValueCount = (count: number): number => count + 1;

export const decodeValueCount = (operand: number, openCount: number): number =>
	operand === 0 ? openCount : operand - 1;

// The base prices include a uniform cycle allowance for instruction supply.
// Every executable encoding of an operation (bytecode.ts) shares its price.
export const BASE_CYCLES = new Uint8Array([
	1, 1, 1, 2, 1, 2, 32, 30,
	1, 2, 1, 8, 16, 160, 2, 2,
	2, 6, 6, 6, 24, 2, 2, 2,
	2, 2, 120, 160, 2, 2, 8, 2,
	2, 2, 2, 1, 1, 2, 2, 2,
	120, 3, 8, 12, 12, 12, 2, 1,
	1, 4, 3, 2, 3, 8, 16, 8,
	16, 8, 1, 187, 2,
]);

// Scalar register operands only; register/count ranges are interpreted by their operation.
export const REGISTER_OPERAND_A = 1;
export const REGISTER_OPERAND_B = 2;
export const REGISTER_OPERAND_C = 4;
export const OPCODE_SCALAR_REGISTER_READS = new Uint8Array([
	2, 0, 0, 2, 1, 0, 1, 0,
	0, 3, 1, 6, 7, 0, 6, 6,
	6, 6, 6, 6, 6, 6, 6, 6,
	6, 6, 6, 0, 2, 2, 2, 2,
	6, 6, 6, 0, 1, 0, 1, 1,
	0, 0, 1, 0, 1, 0, 2, 0,
	2, 0, 0, 0, 1, 2, 5, 2,
	5, 2, 0, 0, 1,
]);

export const OPCODE_WRITES_REGISTER_A = new Uint8Array([
	1, 1, 0, 1, 0, 1, 0, 0,
	1, 0, 0, 1, 0, 1, 1, 1,
	1, 1, 1, 1, 1, 1, 1, 1,
	1, 1, 1, 1, 1, 1, 1, 1,
	0, 0, 0, 1, 0, 0, 0, 0,
	1, 1, 0, 0, 0, 0, 0, 0,
	1, 0, 0, 1, 0, 1, 0, 1,
	0, 1, 0, 1, 0,
]);
