// One fixed 32-bit instruction word, laid out like LuaJIT's lj_bc.h:
//   | B(8) | C(8) | A(8) | OP(8) |   format ABC
//   |    D(16)    | A(8) | OP(8) |   format AD
// A jump stores J biased by INSTRUCTION_JUMP_BIAS in D, counted in words
// from the successor instruction.
export const INSTRUCTION_BYTES = 4;

export const MAX_INSTRUCTION_A = 0xff;
export const MAX_INSTRUCTION_B = 0xff;
export const MAX_INSTRUCTION_C = 0xff;
export const MAX_INSTRUCTION_D = 0xffff;
export const INSTRUCTION_JUMP_BIAS = 0x8000;
export const MIN_INSTRUCTION_J = -INSTRUCTION_JUMP_BIAS;
export const MAX_INSTRUCTION_J = MAX_INSTRUCTION_D - INSTRUCTION_JUMP_BIAS;
export const MIN_INSTRUCTION_SD = -0x8000;
export const MAX_INSTRUCTION_SD = 0x7fff;
// LJ_MAX_SLOTS: register operands and frame sizes stay below NO_REG.
export const MAX_FUNCTION_SLOTS = 250;
// A frame link holds a resume position inside a function in 14 bits
// (machine/cpu/frames/call_state.ts); a longer function is rejected when compiled
// and when its image is loaded.
export const MAX_FUNCTION_INSTRUCTIONS = 1 << 14;
// Constants a C/B operand can name directly; LOADK reaches the rest through D.
export const MAX_SHORT_CONSTANT = MAX_INSTRUCTION_C;

export function instructionOp(word: number): number { return word & 0xff; }
export function instructionA(word: number): number { return (word >>> 8) & 0xff; }
export function instructionB(word: number): number { return word >>> 24; }
export function instructionC(word: number): number { return (word >>> 16) & 0xff; }
export function instructionD(word: number): number { return word >>> 16; }
export function instructionJ(word: number): number { return (word >>> 16) - INSTRUCTION_JUMP_BIAS; }
export function instructionSD(word: number): number { return word >> 16; }

export function instructionABC(op: number, a: number, b: number, c: number): number {
	return (op | (a << 8) | (c << 16) | (b << 24)) >>> 0;
}

export function instructionAD(op: number, a: number, d: number): number {
	return (op | (a << 8) | (d << 16)) >>> 0;
}

export function instructionAJ(op: number, a: number, j: number): number {
	return instructionAD(op, a, j + INSTRUCTION_JUMP_BIAS);
}

export function instructionASD(op: number, a: number, sd: number): number {
	return instructionAD(op, a, sd & 0xffff);
}

// Absolute guest PC of a J operand at pc.
export function instructionJumpTarget(pc: number, word: number): number {
	return (pc + (1 + instructionJ(word)) * INSTRUCTION_BYTES) >>> 0;
}

export function writeInstructionWord(code: Uint8Array, index: number, word: number): void {
	const offset = index * INSTRUCTION_BYTES;
	code[offset] = word & 0xff;
	code[offset + 1] = (word >>> 8) & 0xff;
	code[offset + 2] = (word >>> 16) & 0xff;
	code[offset + 3] = (word >>> 24) & 0xff;
}

export function readInstructionWord(code: Uint8Array, index: number): number {
	const offset = index * INSTRUCTION_BYTES;
	return (code[offset]
		| (code[offset + 1] << 8)
		| (code[offset + 2] << 16)
		| (code[offset + 3] << 24)) >>> 0;
}
