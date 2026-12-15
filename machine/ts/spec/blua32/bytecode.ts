import { BASE_CYCLES, OpCode, ValueMoveKind } from './opcode';
import { F64_ACCESS_EXTRA_CYCLES, MemoryAccessKind } from './memory_access_kind';
import {
	instructionA, instructionB, instructionC, instructionD, instructionJ, instructionOp, instructionSD,
	INSTRUCTION_BYTES,
} from './instruction_format';

// Executable BLua32 opcodes. As in LuaJIT (lj_bc.h), operand kinds are part
// of the opcode: a handler never tests a register/constant selector.
// K operands are function-local constant indices: constPool[constantBase + k].
// Arithmetic and comparison variants are kind-major: VK, KV, VV.
export const enum Bc {
	MOV, MOVFI, MOVIF,
	LOADK, KSMI, KBOOL, LOADNIL, LOADKR,
	GETGL, SETGL, GETSGL, SETSGL,
	GETUP, SETUP,
	GETT, GETFIELD, GETI, SELF,
	SETT, SETTK, SETFIELD, SETFIELDK, SETI, SETIK,
	NEWT, TDUP, SETLIST,
	ADDVK, SUBVK, MULVK, DIVVK, MODVK, IDIVVK, POWVK, BANDVK, BORVK, BXORVK, SHLVK, SHRVK,
	ADDKV, SUBKV, MULKV, DIVKV, MODKV, IDIVKV, POWKV, BANDKV, BORKV, BXORKV, SHLKV, SHRKV,
	ADDVV, SUBVV, MULVV, DIVVV, MODVV, IDIVVV, POWVV, BANDVV, BORVV, BXORVV, SHLVV, SHRVV,
	UNM, NOT, LEN, BNOT,
	CONCAT, CONCATN,
	EQVK, NEVK, LTVK, NLTVK, LEVK, NLEVK,
	EQKV, NEKV, LTKV, NLTKV, LEKV, NLEKV,
	EQVV, NEVV, LTVV, NLTVV, LEVV, NLEVV,
	JMP, JMPIF, JMPIFNOT, FORPREP, FORLOOP, ISNEXT, ITERN, ITERL,
	CALL, RET, VARARG, TBC, ERRNNIL,
	CLOSURE, CLOSUREREG,
	LDW, LDU8, LDU16, LDU32, LDF32, LDF64,
	STW, STU8, STU16, STU32, STF32, STF64,
	STWORDS,
	MFC0, MTC0, RFE, ABS, FLOOR, CEIL, ROUND, UCLO, CALLT, HALT,
}

export const BC_COUNT = Bc.HALT + 1;
export const BC_ARITH_FIRST_VK = Bc.ADDVK;
export const BC_ARITH_FIRST_KV = Bc.ADDKV;
export const BC_ARITH_FIRST_VV = Bc.ADDVV;
export const BC_ARITH_COUNT = Bc.ADDKV - Bc.ADDVK;
export const BC_COMPARE_FIRST_VK = Bc.EQVK;
export const BC_COMPARE_FIRST_KV = Bc.EQKV;
export const BC_COMPARE_FIRST_VV = Bc.EQVV;
export const BC_COMPARE_COUNT = Bc.EQKV - Bc.EQVK;
export const BC_LOAD_FIRST = Bc.LDW;
export const BC_STORE_FIRST = Bc.STW;

export const enum BcFormat { ABC, AD, AJ, ASD }

// Arithmetic operations in variant order.
export const BC_ARITH_OPERATIONS: readonly OpCode[] = [
	OpCode.ADD, OpCode.SUB, OpCode.MUL, OpCode.DIV, OpCode.MOD, OpCode.FLOORDIV, OpCode.POW,
	OpCode.BAND, OpCode.BOR, OpCode.BXOR, OpCode.SHL, OpCode.SHR,
];
// Comparisons in variant order: (operation, skip-next-unless value).
export const BC_COMPARE_OPERATIONS: readonly OpCode[] = [OpCode.EQ, OpCode.EQ, OpCode.LT, OpCode.LT, OpCode.LE, OpCode.LE];
export const BC_COMPARE_EXPECTED: readonly number[] = [1, 0, 1, 0, 1, 0];
// Memory access kinds in LD*/ST* variant order.
export const BC_MEMORY_KINDS: readonly MemoryAccessKind[] = [
	MemoryAccessKind.Word, MemoryAccessKind.U8, MemoryAccessKind.U16LE,
	MemoryAccessKind.U32LE, MemoryAccessKind.F32LE, MemoryAccessKind.F64LE,
];

const operations = new Uint8Array(BC_COUNT);
const formats = new Uint8Array(BC_COUNT);
const row = (bc: Bc, op: OpCode, format: BcFormat) => { operations[bc] = op; formats[bc] = format; };
row(Bc.MOV, OpCode.MOV, BcFormat.AD);
row(Bc.MOVFI, OpCode.MOV, BcFormat.AD);
row(Bc.MOVIF, OpCode.MOV, BcFormat.AD);
row(Bc.LOADK, OpCode.LOADK, BcFormat.AD);
row(Bc.KSMI, OpCode.KSMI, BcFormat.ASD);
row(Bc.KBOOL, OpCode.KBOOL, BcFormat.AD);
row(Bc.LOADNIL, OpCode.LOADNIL, BcFormat.AD);
row(Bc.LOADKR, OpCode.LOADKR, BcFormat.AD);
row(Bc.GETGL, OpCode.GETGL, BcFormat.AD);
row(Bc.SETGL, OpCode.SETGL, BcFormat.AD);
row(Bc.GETSGL, OpCode.GETGL, BcFormat.AD);
row(Bc.SETSGL, OpCode.SETGL, BcFormat.AD);
row(Bc.GETUP, OpCode.GETUP, BcFormat.AD);
row(Bc.SETUP, OpCode.SETUP, BcFormat.AD);
row(Bc.GETT, OpCode.GETT, BcFormat.ABC);
row(Bc.GETFIELD, OpCode.GETFIELD, BcFormat.ABC);
row(Bc.GETI, OpCode.GETI, BcFormat.ABC);
row(Bc.SELF, OpCode.SELF, BcFormat.ABC);
row(Bc.SETT, OpCode.SETT, BcFormat.ABC);
row(Bc.SETTK, OpCode.SETT, BcFormat.ABC);
row(Bc.SETFIELD, OpCode.SETFIELD, BcFormat.ABC);
row(Bc.SETFIELDK, OpCode.SETFIELD, BcFormat.ABC);
row(Bc.SETI, OpCode.SETI, BcFormat.ABC);
row(Bc.SETIK, OpCode.SETI, BcFormat.ABC);
row(Bc.NEWT, OpCode.NEWT, BcFormat.ABC);
row(Bc.TDUP, OpCode.TDUP, BcFormat.AD);
row(Bc.SETLIST, OpCode.SETLIST, BcFormat.AD);
for (let i = 0; i < BC_ARITH_COUNT; i += 1) {
	row(BC_ARITH_FIRST_VK + i, BC_ARITH_OPERATIONS[i], BcFormat.ABC);
	row(BC_ARITH_FIRST_KV + i, BC_ARITH_OPERATIONS[i], BcFormat.ABC);
	row(BC_ARITH_FIRST_VV + i, BC_ARITH_OPERATIONS[i], BcFormat.ABC);
}
row(Bc.UNM, OpCode.UNM, BcFormat.AD);
row(Bc.NOT, OpCode.NOT, BcFormat.AD);
row(Bc.LEN, OpCode.LEN, BcFormat.AD);
row(Bc.BNOT, OpCode.BNOT, BcFormat.AD);
row(Bc.CONCAT, OpCode.CONCAT, BcFormat.ABC);
row(Bc.CONCATN, OpCode.CONCATN, BcFormat.ABC);
for (let i = 0; i < BC_COMPARE_COUNT; i += 1) {
	row(BC_COMPARE_FIRST_VK + i, BC_COMPARE_OPERATIONS[i], BcFormat.ABC);
	row(BC_COMPARE_FIRST_KV + i, BC_COMPARE_OPERATIONS[i], BcFormat.ABC);
	row(BC_COMPARE_FIRST_VV + i, BC_COMPARE_OPERATIONS[i], BcFormat.ABC);
}
row(Bc.JMP, OpCode.JMP, BcFormat.AJ);
row(Bc.UCLO, OpCode.UCLO, BcFormat.AJ);
row(Bc.JMPIF, OpCode.JMPIF, BcFormat.AJ);
row(Bc.JMPIFNOT, OpCode.JMPIFNOT, BcFormat.AJ);
row(Bc.FORPREP, OpCode.FORPREP, BcFormat.AJ);
row(Bc.FORLOOP, OpCode.FORLOOP, BcFormat.AJ);
row(Bc.ISNEXT, OpCode.ISNEXT, BcFormat.AJ);
row(Bc.ITERN, OpCode.ITERN, BcFormat.ABC);
row(Bc.ITERL, OpCode.ITERL, BcFormat.AJ);
row(Bc.CALL, OpCode.CALL, BcFormat.ABC);
row(Bc.CALLT, OpCode.CALLT, BcFormat.ABC);
row(Bc.RET, OpCode.RET, BcFormat.AD);
row(Bc.VARARG, OpCode.VARARG, BcFormat.AD);
row(Bc.TBC, OpCode.TBC, BcFormat.AD);
row(Bc.ERRNNIL, OpCode.ERRNNIL, BcFormat.AD);
row(Bc.CLOSURE, OpCode.CLOSURE, BcFormat.AD);
row(Bc.CLOSUREREG, OpCode.CLOSURE, BcFormat.AD);
for (let i = 0; i < BC_MEMORY_KINDS.length; i += 1) {
	row(BC_LOAD_FIRST + i, OpCode.LOAD_MEM_D, BcFormat.ABC);
	row(BC_STORE_FIRST + i, OpCode.STORE_MEM_D, BcFormat.ABC);
}
row(Bc.STWORDS, OpCode.STORE_MEM_WORDS, BcFormat.ABC);
row(Bc.MFC0, OpCode.MFC0, BcFormat.AD);
row(Bc.MTC0, OpCode.MTC0, BcFormat.AD);
row(Bc.RFE, OpCode.RFE, BcFormat.AD);
row(Bc.ABS, OpCode.ABS, BcFormat.AD);
row(Bc.FLOOR, OpCode.FLOOR, BcFormat.AD);
row(Bc.CEIL, OpCode.CEIL, BcFormat.AD);
row(Bc.ROUND, OpCode.ROUND, BcFormat.AD);
row(Bc.HALT, OpCode.HALT, BcFormat.AD);

// Semantic operation of each executable opcode.
export const BC_OPERATION: Readonly<Uint8Array> = operations;
export const BC_FORMAT: Readonly<Uint8Array> = formats;

const cycles = new Uint8Array(BC_COUNT);
for (let bc = 0; bc < BC_COUNT; bc += 1) cycles[bc] = BASE_CYCLES[operations[bc]];
cycles[Bc.LDF64] += F64_ACCESS_EXTRA_CYCLES;
cycles[Bc.STF64] += F64_ACCESS_EXTRA_CYCLES;
// Issue tariff of each executable opcode: its operation's price.
export const BC_CYCLES: Readonly<Uint8Array> = cycles;

export function bcHasJump(bc: number): boolean {
	return formats[bc] === BcFormat.AJ;
}

// Comparisons skip their successor when taken.
export function bcSkipsNext(bc: number): boolean {
	return bc >= BC_COMPARE_FIRST_VK && bc < BC_COMPARE_FIRST_VV + BC_COMPARE_COUNT;
}

// Operations that can terminate a function. A suspending C tail call can still have a resume RETURN.
export function bcEndsFlow(bc: number): boolean {
	return bc === Bc.JMP || bc === Bc.UCLO || bc === Bc.ISNEXT || bc === Bc.CALLT || bc === Bc.RET || bc === Bc.RFE;
}

// One instruction in the semantic operand model of opcode.ts. Constants are
// image constant indices: RK operands -1-index, LOADK/GETFIELD/SELF/SETFIELD
// key operands the index itself. Jumps carry their absolute target PC in bx.
export type DecodedOperation = {
	op: OpCode;
	a: number;
	b: number;
	c: number;
	bx: number;
};

export function decodeOperation(word: number, pc: number, constantBase: number, out: DecodedOperation): DecodedOperation {
	const bc = instructionOp(word);
	const a = instructionA(word), b = instructionB(word), c = instructionC(word), d = instructionD(word);
	out.op = operations[bc] as OpCode;
	out.a = a;
	out.b = 0;
	out.c = 0;
	out.bx = 0;
	if (bc >= BC_ARITH_FIRST_VK && bc < BC_ARITH_FIRST_VV + BC_ARITH_COUNT) {
		out.b = bc >= BC_ARITH_FIRST_KV && bc < BC_ARITH_FIRST_VV ? -1 - (constantBase + b) : b;
		out.c = bc < BC_ARITH_FIRST_KV ? -1 - (constantBase + c) : c;
		return out;
	}
	if (bc >= BC_COMPARE_FIRST_VK && bc < BC_COMPARE_FIRST_VV + BC_COMPARE_COUNT) {
		const variant = (bc - BC_COMPARE_FIRST_VK) % BC_COMPARE_COUNT;
		out.a = BC_COMPARE_EXPECTED[variant];
		out.b = bc >= BC_COMPARE_FIRST_KV && bc < BC_COMPARE_FIRST_VV ? -1 - (constantBase + b) : b;
		out.c = bc < BC_COMPARE_FIRST_KV ? -1 - (constantBase + c) : c;
		return out;
	}
	if (bc >= BC_LOAD_FIRST && bc < BC_STORE_FIRST + BC_MEMORY_KINDS.length) {
		out.b = b;
		out.c = BC_MEMORY_KINDS[(bc - BC_LOAD_FIRST) % BC_MEMORY_KINDS.length];
		out.bx = c;
		return out;
	}
	switch (bc) {
		case Bc.MOV: out.b = d; out.c = ValueMoveKind.Copy; break;
		case Bc.MOVFI: out.b = d; out.c = ValueMoveKind.FloatBits; break;
		case Bc.MOVIF: out.b = d; out.c = ValueMoveKind.FloatFromBits; break;
		case Bc.LOADK: out.bx = constantBase + d; break;
		case Bc.KSMI: out.bx = instructionSD(word); break;
		case Bc.GETGL: case Bc.SETGL: out.bx = d; break;
		case Bc.GETSGL: case Bc.SETSGL: out.b = 1; out.bx = d; break;
		case Bc.GETFIELD: case Bc.SELF: out.b = b; out.c = constantBase + c; break;
		case Bc.SETTK: case Bc.SETIK: out.b = b; out.c = -1 - (constantBase + c); break;
		case Bc.SETFIELD: out.b = constantBase + b; out.c = c; break;
		case Bc.SETFIELDK: out.b = constantBase + b; out.c = -1 - (constantBase + c); break;
		case Bc.SETLIST: out.bx = d; break;
		// bx: image constant holding the function record address.
		case Bc.CLOSURE: out.bx = constantBase + d; break;
		// bx: image constant holding the template ordinal.
		case Bc.TDUP: out.bx = constantBase + d; break;
		// c = 1: bx is the register holding a function record address.
		case Bc.CLOSUREREG: out.bx = d; out.c = 1; break;
		case Bc.JMP: case Bc.UCLO: case Bc.JMPIF: case Bc.JMPIFNOT: case Bc.FORPREP: case Bc.FORLOOP: case Bc.ISNEXT: case Bc.ITERL:
			out.bx = (pc + (1 + instructionJ(word)) * INSTRUCTION_BYTES) >>> 0;
			break;
		default:
			if (formats[bc] === BcFormat.AD) out.b = d;
			else { out.b = b; out.c = c; }
			break;
	}
	return out;
}
