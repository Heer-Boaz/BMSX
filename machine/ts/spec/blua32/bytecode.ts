import { BASE_CYCLES, OpCode } from './opcode';
import { F64_ACCESS_EXTRA_CYCLES, MemoryAccessKind } from './memory_access_kind';

// BLua32 opcodes: LuaJIT's lj_bc.h BCDEF, in its order, plus the Lua 5.5 and
// hardware instructions LuaJIT has no counterpart for. Operand kinds are part
// of the opcode. A comparison and a unary test are always followed by a JMP that
// the handler itself takes or skips. A function's bc[0] is FUNCF or FUNCV.
//
// Constants are split as in GCproto: `str`, `func` and `tab` operands index
// the collectable constants below `k` (kgc), `num` operands the 8-byte Values
// from `k` upwards (kn). A kn entry is any non-collectable Value: a number, a
// ROM function, a builtin or a ROM table.
export const enum Bc {
	// Comparisons. ORDER OPR.
	ISLT, ISGE, ISLE, ISGT,
	ISEQV, ISNEV, ISEQS, ISNES, ISEQN, ISNEN, ISEQP, ISNEP,
	// Unary test and copy.
	ISTC, ISFC, IST, ISF,
	// Unary operations.
	MOV, NOT, UNM, LEN, BNOT,
	// Binary operations. ORDER ARITH: VN, NV, VV.
	ADDVN, SUBVN, MULVN, DIVVN, MODVN, IDIVVN,
	ADDNV, SUBNV, MULNV, DIVNV, MODNV, IDIVNV,
	ADDVV, SUBVV, MULVV, DIVVV, MODVV, IDIVVV,
	POW, BAND, BOR, BXOR, SHL, SHR,
	CAT,
	// Constants.
	KSTR, KSHORT, KNUM, KPRI, KNIL,
	// Upvalues and functions.
	UGET, USETV, USETS, USETN, USETP, UCLO, FNEW,
	// Tables.
	TNEW, TDUP,
	TGETV, TGETS, TGETB,
	TSETV, TSETS, TSETB, TSETM,
	// Calls and varargs. M: the arguments end at MULTRES. T: tail call.
	CALLM, CALL, CALLMT, CALLT, ITERN, VARG, ISNEXT,
	// Returns.
	RETM, RET, RET0, RET1,
	// Loops and branches.
	FORI, FORL, ITERL, JMP,
	// Function headers.
	FUNCF, FUNCV,
	// Lua 5.5.
	TBC, ERRNNIL,
	// Globals by bank slot.
	GETGL, SETGL, GETSGL, SETSGL,
	// Word and number conversions.
	MOVFI, MOVIF, MOVIS, ABS, FLOOR, CEIL, ROUND,
	// Bus access.
	LDW, LDU8, LDU16, LDU32, LDF32, LDF64,
	STW, STU8, STU16, STU32, STF32, STF64,
	STWORDS,
	// System control.
	MFC0, MTC0, RFE, HALT,
}

export const BC_COUNT = Bc.HALT + 1;
export const BC_ARITH_COUNT = Bc.ADDNV - Bc.ADDVN;
export const BC_LOAD_FIRST = Bc.LDW;
export const BC_STORE_FIRST = Bc.STW;

// lj_bc.h BCMode: what an operand field names.
export const enum BcMode {
	none,
	dst,    // written register
	base,   // first register of a range, read and written
	var,    // read register
	rbase,  // first register of a read range
	uv,     // upvalue index
	lit,    // literal
	lits,   // signed literal
	pri,    // nil, false or true by ValueTag
	num,    // kn index
	str,    // kgc index of a String
	tab,    // kgc index of a static table record
	func,   // kgc index of a prototype
	jump,   // biased branch offset
}

// Arithmetic operators in variant order.
export const BC_ARITH_OPERATIONS: readonly OpCode[] = [
	OpCode.ADD, OpCode.SUB, OpCode.MUL, OpCode.DIV, OpCode.MOD, OpCode.FLOORDIV,
];
// Memory access kinds in LD*/ST* variant order.
export const BC_MEMORY_KINDS: readonly MemoryAccessKind[] = [
	MemoryAccessKind.Word, MemoryAccessKind.U8, MemoryAccessKind.U16LE,
	MemoryAccessKind.U32LE, MemoryAccessKind.F32LE, MemoryAccessKind.F64LE,
];

const modeA = new Uint8Array(BC_COUNT), modeB = new Uint8Array(BC_COUNT), modeCD = new Uint8Array(BC_COUNT);
const cycles = new Uint8Array(BC_COUNT);
const names: string[] = new Array(BC_COUNT);
// A row with a B mode is format ABC, any other row format AD.
const row = (bc: Bc, name: string, a: BcMode, b: BcMode, cd: BcMode, price: number) => {
	names[bc] = name; modeA[bc] = a; modeB[bc] = b; modeCD[bc] = cd; cycles[bc] = price;
};
const price = (op: OpCode) => BASE_CYCLES[op];
const none = BcMode.none, dst = BcMode.dst, base = BcMode.base, reg = BcMode.var, rbase = BcMode.rbase, uv = BcMode.uv;
const lit = BcMode.lit, lits = BcMode.lits, pri = BcMode.pri, num = BcMode.num, str = BcMode.str, tab = BcMode.tab;
const func = BcMode.func, jump = BcMode.jump;

row(Bc.ISLT, 'ISLT', reg, none, reg, price(OpCode.LT));
row(Bc.ISGE, 'ISGE', reg, none, reg, price(OpCode.LT));
row(Bc.ISLE, 'ISLE', reg, none, reg, price(OpCode.LE));
row(Bc.ISGT, 'ISGT', reg, none, reg, price(OpCode.LE));
row(Bc.ISEQV, 'ISEQV', reg, none, reg, price(OpCode.EQ));
row(Bc.ISNEV, 'ISNEV', reg, none, reg, price(OpCode.EQ));
row(Bc.ISEQS, 'ISEQS', reg, none, str, price(OpCode.EQ));
row(Bc.ISNES, 'ISNES', reg, none, str, price(OpCode.EQ));
row(Bc.ISEQN, 'ISEQN', reg, none, num, price(OpCode.EQ));
row(Bc.ISNEN, 'ISNEN', reg, none, num, price(OpCode.EQ));
row(Bc.ISEQP, 'ISEQP', reg, none, pri, price(OpCode.EQ));
row(Bc.ISNEP, 'ISNEP', reg, none, pri, price(OpCode.EQ));
row(Bc.ISTC, 'ISTC', dst, none, reg, price(OpCode.JMPIF));
row(Bc.ISFC, 'ISFC', dst, none, reg, price(OpCode.JMPIFNOT));
row(Bc.IST, 'IST', none, none, reg, price(OpCode.JMPIF));
row(Bc.ISF, 'ISF', none, none, reg, price(OpCode.JMPIFNOT));
row(Bc.MOV, 'MOV', dst, none, reg, price(OpCode.MOV));
row(Bc.NOT, 'NOT', dst, none, reg, price(OpCode.NOT));
row(Bc.UNM, 'UNM', dst, none, reg, price(OpCode.UNM));
row(Bc.LEN, 'LEN', dst, none, reg, price(OpCode.LEN));
row(Bc.BNOT, 'BNOT', dst, none, reg, price(OpCode.BNOT));
const ARITH_NAMES = ['ADD', 'SUB', 'MUL', 'DIV', 'MOD', 'IDIV'];
for (let i = 0; i < BC_ARITH_COUNT; i += 1) {
	row(Bc.ADDVN + i, `${ARITH_NAMES[i]}VN`, dst, reg, num, price(BC_ARITH_OPERATIONS[i]));
	row(Bc.ADDNV + i, `${ARITH_NAMES[i]}NV`, dst, reg, num, price(BC_ARITH_OPERATIONS[i]));
	row(Bc.ADDVV + i, `${ARITH_NAMES[i]}VV`, dst, reg, reg, price(BC_ARITH_OPERATIONS[i]));
}
row(Bc.POW, 'POW', dst, reg, reg, price(OpCode.POW));
row(Bc.BAND, 'BAND', dst, reg, reg, price(OpCode.BAND));
row(Bc.BOR, 'BOR', dst, reg, reg, price(OpCode.BOR));
row(Bc.BXOR, 'BXOR', dst, reg, reg, price(OpCode.BXOR));
row(Bc.SHL, 'SHL', dst, reg, reg, price(OpCode.SHL));
row(Bc.SHR, 'SHR', dst, reg, reg, price(OpCode.SHR));
row(Bc.CAT, 'CAT', dst, rbase, rbase, price(OpCode.CONCATN));
row(Bc.KSTR, 'KSTR', dst, none, str, price(OpCode.LOADK));
row(Bc.KSHORT, 'KSHORT', dst, none, lits, price(OpCode.KSMI));
row(Bc.KNUM, 'KNUM', dst, none, num, price(OpCode.LOADK));
row(Bc.KPRI, 'KPRI', dst, none, pri, price(OpCode.KBOOL));
row(Bc.KNIL, 'KNIL', base, none, base, price(OpCode.LOADNIL));
row(Bc.UGET, 'UGET', dst, none, uv, price(OpCode.GETUP));
row(Bc.USETV, 'USETV', uv, none, reg, price(OpCode.SETUP));
row(Bc.USETS, 'USETS', uv, none, str, price(OpCode.SETUP));
row(Bc.USETN, 'USETN', uv, none, num, price(OpCode.SETUP));
row(Bc.USETP, 'USETP', uv, none, pri, price(OpCode.SETUP));
row(Bc.UCLO, 'UCLO', rbase, none, jump, price(OpCode.UCLO));
row(Bc.FNEW, 'FNEW', dst, none, func, price(OpCode.CLOSURE));
row(Bc.TNEW, 'TNEW', dst, none, lit, price(OpCode.NEWT));
row(Bc.TDUP, 'TDUP', dst, none, tab, price(OpCode.TDUP));
row(Bc.TGETV, 'TGETV', dst, reg, reg, price(OpCode.GETT));
row(Bc.TGETS, 'TGETS', dst, reg, str, price(OpCode.GETFIELD));
row(Bc.TGETB, 'TGETB', dst, reg, lit, price(OpCode.GETI));
row(Bc.TSETV, 'TSETV', reg, reg, reg, price(OpCode.SETT));
row(Bc.TSETS, 'TSETS', reg, reg, str, price(OpCode.SETFIELD));
row(Bc.TSETB, 'TSETB', reg, reg, lit, price(OpCode.SETI));
row(Bc.TSETM, 'TSETM', base, none, num, price(OpCode.SETLIST));
row(Bc.CALLM, 'CALLM', base, lit, lit, price(OpCode.CALL));
row(Bc.CALL, 'CALL', base, lit, lit, price(OpCode.CALL));
row(Bc.CALLMT, 'CALLMT', base, none, lit, price(OpCode.CALLT));
row(Bc.CALLT, 'CALLT', base, none, lit, price(OpCode.CALLT));
row(Bc.ITERN, 'ITERN', base, lit, lit, price(OpCode.ITERN));
row(Bc.VARG, 'VARG', base, lit, lit, price(OpCode.VARARG));
row(Bc.ISNEXT, 'ISNEXT', base, none, jump, price(OpCode.ISNEXT));
row(Bc.RETM, 'RETM', base, none, lit, price(OpCode.RET));
row(Bc.RET, 'RET', rbase, none, lit, price(OpCode.RET));
row(Bc.RET0, 'RET0', rbase, none, lit, price(OpCode.RET));
row(Bc.RET1, 'RET1', rbase, none, lit, price(OpCode.RET));
row(Bc.FORI, 'FORI', base, none, jump, price(OpCode.FORPREP));
row(Bc.FORL, 'FORL', base, none, jump, price(OpCode.FORLOOP));
row(Bc.ITERL, 'ITERL', base, none, jump, price(OpCode.ITERL));
row(Bc.JMP, 'JMP', rbase, none, jump, price(OpCode.JMP));
// A call's price covers its callee's header.
row(Bc.FUNCF, 'FUNCF', rbase, none, none, 0);
row(Bc.FUNCV, 'FUNCV', rbase, none, none, 0);
row(Bc.TBC, 'TBC', reg, none, none, price(OpCode.TBC));
row(Bc.ERRNNIL, 'ERRNNIL', reg, none, none, price(OpCode.ERRNNIL));
row(Bc.GETGL, 'GETGL', dst, none, lit, price(OpCode.GETGL));
row(Bc.SETGL, 'SETGL', reg, none, lit, price(OpCode.SETGL));
row(Bc.GETSGL, 'GETSGL', dst, none, lit, price(OpCode.GETGL));
row(Bc.SETSGL, 'SETSGL', reg, none, lit, price(OpCode.SETGL));
row(Bc.MOVFI, 'MOVFI', dst, none, reg, price(OpCode.MOV));
row(Bc.MOVIF, 'MOVIF', dst, none, reg, price(OpCode.MOV));
row(Bc.MOVIS, 'MOVIS', dst, none, reg, price(OpCode.MOV));
row(Bc.ABS, 'ABS', dst, none, reg, price(OpCode.ABS));
row(Bc.FLOOR, 'FLOOR', dst, none, reg, price(OpCode.FLOOR));
row(Bc.CEIL, 'CEIL', dst, none, reg, price(OpCode.CEIL));
row(Bc.ROUND, 'ROUND', dst, none, reg, price(OpCode.ROUND));
const MEMORY_NAMES = ['W', 'U8', 'U16', 'U32', 'F32', 'F64'];
for (let i = 0; i < BC_MEMORY_KINDS.length; i += 1) {
	row(BC_LOAD_FIRST + i, `LD${MEMORY_NAMES[i]}`, dst, reg, lit, price(OpCode.LOAD_MEM_D));
	row(BC_STORE_FIRST + i, `ST${MEMORY_NAMES[i]}`, reg, reg, lit, price(OpCode.STORE_MEM_D));
}
cycles[Bc.LDF64] += F64_ACCESS_EXTRA_CYCLES;
cycles[Bc.STF64] += F64_ACCESS_EXTRA_CYCLES;
row(Bc.STWORDS, 'STWORDS', rbase, reg, lit, price(OpCode.STORE_MEM_WORDS));
row(Bc.MFC0, 'MFC0', dst, none, lit, price(OpCode.MFC0));
row(Bc.MTC0, 'MTC0', reg, none, lit, price(OpCode.MTC0));
row(Bc.RFE, 'RFE', none, none, none, price(OpCode.RFE));
row(Bc.HALT, 'HALT', none, none, none, price(OpCode.HALT));

export const BC_NAMES: readonly string[] = names;
export const BC_MODE_A: Readonly<Uint8Array> = modeA;
export const BC_MODE_B: Readonly<Uint8Array> = modeB;
/** Mode of C in format ABC, of D otherwise. */
export const BC_MODE_CD: Readonly<Uint8Array> = modeCD;
// Issue tariff of each opcode.
export const BC_CYCLES: Readonly<Uint8Array> = cycles;

export function bcHasB(bc: number): boolean {
	return modeB[bc] !== BcMode.none;
}

export function bcHasJump(bc: number): boolean {
	return modeCD[bc] === BcMode.jump;
}

/** A comparison or unary test: the next word is its JMP. */
export function bcTakesJump(bc: number): boolean {
	return bc <= Bc.ISF;
}

export function bcIsReturn(bc: number): boolean {
	return bc >= Bc.RETM && bc <= Bc.RET1;
}

// Instructions after which the next word is not reached by falling through.
export function bcEndsFlow(bc: number): boolean {
	return bc === Bc.JMP || bc === Bc.UCLO || bc === Bc.ISNEXT || bc === Bc.CALLT || bc === Bc.CALLMT
		|| bcIsReturn(bc) || bc === Bc.RFE;
}

// TNEW D: the array size, then the hash size as a power of two (lj_bc.h).
export const TNEW_ARRAY_BITS = 11;
export const TNEW_ARRAY_MAX = (1 << TNEW_ARRAY_BITS) - 1;
export function tnewOperand(arraySize: number, hashBits: number): number {
	return Math.min(arraySize, TNEW_ARRAY_MAX) | (hashBits << TNEW_ARRAY_BITS);
}

// VARG B: write the number of extra arguments instead of the arguments.
export const VARG_COUNT = 0xff;
