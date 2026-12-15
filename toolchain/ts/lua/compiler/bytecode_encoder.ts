import { OpCode, ValueMoveKind } from '../../../../machine/ts/spec/blua32/opcode';
import {
	Bc,
	BC_ARITH_FIRST_KV,
	BC_ARITH_FIRST_VK,
	BC_ARITH_FIRST_VV,
	BC_ARITH_OPERATIONS,
	BC_COMPARE_FIRST_KV,
	BC_COMPARE_FIRST_VK,
	BC_COMPARE_FIRST_VV,
	BC_LOAD_FIRST,
	BC_MEMORY_KINDS,
	BC_STORE_FIRST,
} from '../../../../machine/ts/spec/blua32/bytecode';
import {
	INSTRUCTION_BYTES,
	MAX_FUNCTION_SLOTS,
	MAX_INSTRUCTION_C,
	MAX_INSTRUCTION_D,
	MAX_FUNCTION_INSTRUCTIONS,
	MAX_INSTRUCTION_J,
	MAX_INSTRUCTION_SD,
	MAX_SHORT_CONSTANT,
	MIN_INSTRUCTION_J,
	MIN_INSTRUCTION_SD,
	instructionABC,
	instructionAD,
	instructionAJ,
	instructionASD,
	writeInstructionWord,
} from '../../../../machine/ts/spec/blua32/instruction_format';
import type { MemoryAccessKind } from '../../../../machine/ts/spec/blua32/memory_access_kind';
import type { ProgramFunctionConstant } from './program';
import type { ProgramGlobalSlotReloc } from './program_object';
import type { Instruction } from './optimizer';

/** IR tag on a GETGL/SETGL slot operand: the slot names a system global. */
export const IR_SYSTEM_GLOBAL_SLOT = 1 << 16;

const RK_B = 1;
const RK_C = 2;

export type EncodedFunction = {
	code: Uint8Array;
	/** First word of each IR instruction, its operand loads included; [length] = word count. */
	instructionStart: number[];
	/** IR instruction of each word. */
	wordInstruction: Uint32Array;
	constants: ProgramFunctionConstant[];
	globalSlotRelocs: ProgramGlobalSlotReloc[];
	maxStack: number;
};

type Word = { instruction: number; word: number; jumpTarget: number; globalSlot: number };

function compareVariant(op: OpCode, expected: number): number {
	const operation = op === OpCode.EQ ? 0 : op === OpCode.LT ? 1 : 2;
	return operation * 2 + (expected !== 0 ? 0 : 1);
}

function memoryVariant(kind: MemoryAccessKind): number {
	return BC_MEMORY_KINDS.indexOf(kind);
}

function functionConstantKey(constant: ProgramFunctionConstant): string {
	switch (constant.kind) {
		case 'value': return `v${constant.constIndex}`;
		case 'proto': return `p${constant.protoIndex}`;
		case 'template': return `t${constant.templateIndex}`;
		case 'module_init': return `m${constant.symbol}`;
		case 'rom_function': return `f${constant.protoId}`;
		case 'builtin': return `n${constant.id}`;
		case 'system_function': return `s${constant.address}`;
		case 'rom_table': return `r${constant.templateIndex}`;
		case 'system_table': return `u${constant.address}`;
	}
}

function closureConstant(instruction: Instruction): ProgramFunctionConstant {
	const reloc = instruction.symbolicReloc;
	if (reloc === undefined) return { kind: 'proto', protoIndex: instruction.b };
	switch (reloc.kind) {
		case 'module_init': return { kind: 'module_init', symbol: reloc.symbol };
		default: return reloc;
	}
}

// A function value or a ROM table: LOADK of the linked constant itself.
function isFunctionValueLoad(instruction: Instruction): boolean {
	const reloc = instruction.symbolicReloc;
	return reloc !== undefined && reloc.kind !== 'module_init';
}

// LOADK with another symbolic target is the IR's static function load (a CLOSURE).
function isClosureLoad(instruction: Instruction): boolean {
	return instruction.op === OpCode.CLOSURE
		? instruction.closureAddressRegister !== true
		: instruction.op === OpCode.LOADK && instruction.symbolicReloc !== undefined && !isFunctionValueLoad(instruction);
}

function isRkConstant(instruction: Instruction, operand: number): boolean {
	const value = operand === RK_B ? instruction.b : instruction.c;
	return (instruction.rkMask & operand) !== 0 && value < 0;
}

function isSkipOperation(op: OpCode): boolean {
	return op === OpCode.EQ || op === OpCode.LT || op === OpCode.LE;
}

function isArithmetic(op: OpCode): boolean {
	return BC_ARITH_OPERATIONS.includes(op);
}

/**
 * Encodes one function's IR into executable BLua32 words (`bytecode.ts`) and
 * its own constant table, as `lj_parse.c` does for a LuaJIT prototype:
 * constants in 8-bit operand positions get the lowest local indices
 * (`TGETS`/`ADDVN` C); `LOADK` and closures reach the rest through 16-bit D
 * (`KSTR`, `FNEW`). An operand the word cannot hold is loaded into a scratch
 * register above the frame first (`expr_toanyreg`), so jumps into that
 * instruction land on its first operand load.
 */
export function encodeFunctionBytecode(
	instructions: ReadonlyArray<Instruction>,
	frameSlots: number,
): EncodedFunction {
	const constants: ProgramFunctionConstant[] = [];
	const localByKey = new Map<string, number>();
	const local = (constant: ProgramFunctionConstant): number => {
		const key = functionConstantKey(constant);
		let index = localByKey.get(key);
		if (index === undefined) {
			index = constants.length;
			if (index > MAX_INSTRUCTION_D) {
				throw new Error('function has more than 65536 constants');
			}
			constants.push(constant);
			localByKey.set(key, index);
		}
		return index;
	};
	const value = (constIndex: number): number => local({ kind: 'value', constIndex });
	const rkConstIndex = (operand: number): number => -operand - 1;

	// 8-bit positions first, in first use order (lj_parse.c keeps no other order).
	for (const instruction of instructions) {
		const op = instruction.op;
		if (op === OpCode.GETFIELD || op === OpCode.SELF) {
			value(instruction.c);
		} else if (op === OpCode.SETFIELD) {
			value(instruction.b);
			if (isRkConstant(instruction, RK_C)) value(rkConstIndex(instruction.c));
		} else if (op === OpCode.SETT || op === OpCode.SETI) {
			if (isRkConstant(instruction, RK_C)) value(rkConstIndex(instruction.c));
		} else if (isArithmetic(op) || op === OpCode.EQ || op === OpCode.LT || op === OpCode.LE) {
			const bConst = isRkConstant(instruction, RK_B);
			const cConst = isRkConstant(instruction, RK_C);
			if (cConst) value(rkConstIndex(instruction.c));
			else if (bConst) value(rkConstIndex(instruction.b));
		}
	}
	const shortConstant = (constIndex: number): number | null => {
		const index = value(constIndex);
		return index <= MAX_SHORT_CONSTANT ? index : null;
	};

	const scratchBase = frameSlots;
	let scratchUsed = 0;
	const words: Word[] = [];
	const instructionStart = new Array<number>(instructions.length + 1);
	const emit = (instruction: number, word: number, jumpTarget = -1, globalSlot = -1): void => {
		words.push({ instruction, word, jumpTarget, globalSlot });
	};
	const register = (slot: number): number => {
		if (slot < 0 || slot >= MAX_FUNCTION_SLOTS) {
			throw new Error('function or expression too complex');
		}
		return slot;
	};

	for (let index = 0; index < instructions.length; index += 1) {
		const instruction = instructions[index];
		const { op, a, b, c } = instruction;
		instructionStart[index] = words.length;
		let scratch = 0;
		const load = (constIndex: number): number => {
			const slot = scratchBase + scratch;
			scratch += 1;
			emit(index, instructionAD(Bc.LOADK, register(slot), value(constIndex)));
			return slot;
		};
		// A K operand at an 8-bit position, or its register when it does not fit.
		const shortOrLoad = (constIndex: number): { k: boolean; operand: number } => {
			const k = shortConstant(constIndex);
			return k === null ? { k: false, operand: load(constIndex) } : { k: true, operand: k };
		};
		const operandRegister = (operand: number, rk: number): number =>
			isRkConstant(instruction, rk) ? load(rkConstIndex(operand)) : operand;

		if (isClosureLoad(instruction)) {
			emit(index, instructionAD(Bc.CLOSURE, register(a), local(closureConstant(instruction))));
		} else if (isArithmetic(op) || op === OpCode.EQ || op === OpCode.LT || op === OpCode.LE) {
			const variant = isArithmetic(op) ? BC_ARITH_OPERATIONS.indexOf(op) : compareVariant(op, a);
			const dest = isArithmetic(op) ? register(a) : 0;
			let left = b;
			let right = c;
			let first: number;
			if (isRkConstant(instruction, RK_C)) {
				if (isRkConstant(instruction, RK_B)) left = load(rkConstIndex(b));
				const k = shortOrLoad(rkConstIndex(c));
				right = k.operand;
				first = k.k ? (isArithmetic(op) ? BC_ARITH_FIRST_VK : BC_COMPARE_FIRST_VK)
					: (isArithmetic(op) ? BC_ARITH_FIRST_VV : BC_COMPARE_FIRST_VV);
			} else if (isRkConstant(instruction, RK_B)) {
				const k = shortOrLoad(rkConstIndex(b));
				left = k.operand;
				first = k.k ? (isArithmetic(op) ? BC_ARITH_FIRST_KV : BC_COMPARE_FIRST_KV)
					: (isArithmetic(op) ? BC_ARITH_FIRST_VV : BC_COMPARE_FIRST_VV);
			} else {
				first = isArithmetic(op) ? BC_ARITH_FIRST_VV : BC_COMPARE_FIRST_VV;
			}
			emit(index, instructionABC(first + variant, dest, left, right));
		} else {
			switch (op) {
				case OpCode.MOV: {
					const bc = c === ValueMoveKind.Copy ? Bc.MOV : c === ValueMoveKind.FloatBits ? Bc.MOVFI : Bc.MOVIF;
					emit(index, instructionAD(bc, register(a), register(b)));
					break;
				}
				case OpCode.LOADK:
					emit(index, instructionAD(Bc.LOADK, register(a), isFunctionValueLoad(instruction) ? local(closureConstant(instruction)) : value(b)));
					break;
				case OpCode.KSMI:
					if (b < MIN_INSTRUCTION_SD || b > MAX_INSTRUCTION_SD) {
						throw new Error(`[BytecodeEncoder] KSMI operand exceeds range: ${b}`);
					}
					emit(index, instructionASD(Bc.KSMI, register(a), b));
					break;
				case OpCode.KBOOL: emit(index, instructionAD(Bc.KBOOL, register(a), b)); break;
				case OpCode.LOADNIL: emit(index, instructionAD(Bc.LOADNIL, register(a), b)); break;
				case OpCode.LOADKR: emit(index, instructionAD(Bc.LOADKR, register(a), register(b))); break;
				case OpCode.GETGL:
				case OpCode.SETGL: {
					const system = (b & IR_SYSTEM_GLOBAL_SLOT) !== 0;
					const slot = b & ~IR_SYSTEM_GLOBAL_SLOT;
					if (slot > MAX_INSTRUCTION_D) {
						throw new Error('too many global names');
					}
					const bc = op === OpCode.GETGL ? (system ? Bc.GETSGL : Bc.GETGL) : (system ? Bc.SETSGL : Bc.SETGL);
					emit(index, instructionAD(bc, register(a), slot), -1, b);
					break;
				}
				case OpCode.GETUP: emit(index, instructionAD(Bc.GETUP, register(a), b)); break;
				case OpCode.SETUP: emit(index, instructionAD(Bc.SETUP, register(a), b)); break;
				case OpCode.GETT:
					emit(index, instructionABC(Bc.GETT, register(a), register(b), register(operandRegister(c, RK_C))));
					break;
				case OpCode.GETFIELD: {
					const key = shortConstant(c);
					emit(index, key === null
						? instructionABC(Bc.GETT, register(a), register(b), load(c))
						: instructionABC(Bc.GETFIELD, register(a), register(b), key));
					break;
				}
				case OpCode.GETI: emit(index, instructionABC(Bc.GETI, register(a), register(b), c)); break;
				case OpCode.SELF: {
					const key = shortConstant(c);
					if (key !== null) {
						emit(index, instructionABC(Bc.SELF, register(a), register(b), key));
						break;
					}
					// SELF without an 8-bit key: R(A+1) = R(B); R(A) = R(A+1)[K].
					const keySlot = load(c);
					emit(index, instructionAD(Bc.MOV, register(a + 1), register(b)));
					emit(index, instructionABC(Bc.GETT, register(a), register(a + 1), keySlot));
					break;
				}
				case OpCode.SETT:
				case OpCode.SETFIELD:
				case OpCode.SETI: {
					let key = b;
					let keyed: 'register' | 'field' | 'integer' = op === OpCode.SETT ? 'register' : op === OpCode.SETFIELD ? 'field' : 'integer';
					if (op === OpCode.SETT) key = operandRegister(b, RK_B);
					else if (op === OpCode.SETFIELD) {
						const field = shortConstant(b);
						if (field === null) {
							key = load(b);
							keyed = 'register';
						} else key = field;
					}
					let valueOperand = c;
					let valueIsConstant = false;
					if (isRkConstant(instruction, RK_C)) {
						const k = shortOrLoad(rkConstIndex(c));
						valueOperand = k.operand;
						valueIsConstant = k.k;
					}
					const bc = keyed === 'register' ? (valueIsConstant ? Bc.SETTK : Bc.SETT)
						: keyed === 'field' ? (valueIsConstant ? Bc.SETFIELDK : Bc.SETFIELD)
						: (valueIsConstant ? Bc.SETIK : Bc.SETI);
					emit(index, instructionABC(bc, register(a), keyed === 'register' ? register(key) : key,
						valueIsConstant ? valueOperand : register(valueOperand)));
					break;
				}
				case OpCode.NEWT: emit(index, instructionABC(Bc.NEWT, register(a), b, c)); break;
				case OpCode.TDUP: emit(index, instructionAD(Bc.TDUP, register(a), local({ kind: 'template', templateIndex: b }))); break;
				case OpCode.SETLIST: emit(index, instructionAD(Bc.SETLIST, register(a), b)); break;
				case OpCode.ABS: emit(index, instructionAD(Bc.ABS, register(a), register(b))); break;
				case OpCode.FLOOR: emit(index, instructionAD(Bc.FLOOR, register(a), register(b))); break;
				case OpCode.CEIL: emit(index, instructionAD(Bc.CEIL, register(a), register(b))); break;
				case OpCode.ROUND: emit(index, instructionAD(Bc.ROUND, register(a), register(b))); break;
				case OpCode.UNM: emit(index, instructionAD(Bc.UNM, register(a), register(b))); break;
				case OpCode.NOT: emit(index, instructionAD(Bc.NOT, register(a), register(b))); break;
				case OpCode.LEN: emit(index, instructionAD(Bc.LEN, register(a), register(b))); break;
				case OpCode.BNOT: emit(index, instructionAD(Bc.BNOT, register(a), register(b))); break;
				case OpCode.CONCAT: {
					const left = operandRegister(b, RK_B);
					const right = operandRegister(c, RK_C);
					emit(index, instructionABC(Bc.CONCAT, register(a), register(left), register(right)));
					break;
				}
				case OpCode.CONCATN: emit(index, instructionABC(Bc.CONCATN, register(a), register(b), c)); break;
				case OpCode.JMP: case OpCode.UCLO:
				case OpCode.JMPIF:
				case OpCode.JMPIFNOT:
				case OpCode.FORPREP:
				case OpCode.FORLOOP:
				case OpCode.ISNEXT:
				case OpCode.ITERL: {
					if (instruction.target === null) {
						throw new Error('[BytecodeEncoder] Unpatched jump instruction.');
					}
					const bc = op === OpCode.JMP ? Bc.JMP : op === OpCode.UCLO ? Bc.UCLO : op === OpCode.JMPIF ? Bc.JMPIF : op === OpCode.JMPIFNOT ? Bc.JMPIFNOT
						: op === OpCode.FORPREP ? Bc.FORPREP : op === OpCode.FORLOOP ? Bc.FORLOOP : op === OpCode.ISNEXT ? Bc.ISNEXT : Bc.ITERL;
					emit(index, instructionAD(bc, a, 0), instruction.target);
					break;
				}
				case OpCode.ITERN: emit(index, instructionABC(Bc.ITERN, register(a), b, c)); break;
				case OpCode.CALLT:
					emit(index, instructionABC(Bc.CALLT, register(a), b, 0));
					// lparser.c retstat: only a C target can need the resume RETURN.
					if (instruction.mayCallBuiltin) emit(index, instructionAD(Bc.RET, register(a), 0));
					break;
				case OpCode.CALL: emit(index, instructionABC(Bc.CALL, register(a), b, c)); break;
				case OpCode.RET: emit(index, instructionAD(Bc.RET, register(a), b)); break;
				case OpCode.VARARG: emit(index, instructionAD(Bc.VARARG, register(a), b)); break;
				case OpCode.TBC: emit(index, instructionAD(Bc.TBC, register(a), 0)); break;
				case OpCode.ERRNNIL: emit(index, instructionAD(Bc.ERRNNIL, register(a), 0)); break;
				case OpCode.CLOSURE:
					emit(index, instructionAD(Bc.CLOSUREREG, register(a), register(b)));
					break;
				case OpCode.LOAD_MEM_D:
				case OpCode.STORE_MEM_D: {
					const disp = instruction.disp ?? 0;
					if (disp < 0 || disp > MAX_INSTRUCTION_C) {
						throw new Error(`[BytecodeEncoder] Displacement operand exceeds range: ${disp}`);
					}
					const first = op === OpCode.LOAD_MEM_D ? BC_LOAD_FIRST : BC_STORE_FIRST;
					emit(index, instructionABC(first + memoryVariant(c as MemoryAccessKind), register(a), register(b), disp));
					break;
				}
				case OpCode.STORE_MEM_WORDS: emit(index, instructionABC(Bc.STWORDS, register(a), register(b), c)); break;
				case OpCode.MFC0: emit(index, instructionAD(Bc.MFC0, register(a), b)); break;
				case OpCode.MTC0: emit(index, instructionAD(Bc.MTC0, register(a), b)); break;
				case OpCode.RFE: emit(index, instructionAD(Bc.RFE, 0, 0)); break;
				case OpCode.HALT: emit(index, instructionAD(Bc.HALT, 0, 0)); break;
				default:
					throw new Error(`[BytecodeEncoder] Unsupported operation ${op}.`);
			}
		}
		const loads = words.length - instructionStart[index] - 1;
		if (loads !== 0 && index > 0 && isSkipOperation(instructions[index - 1].op)) {
			throw new Error('[BytecodeEncoder] A skipped instruction needs operand loads.');
		}
		scratchUsed = Math.max(scratchUsed, scratch);
	}
	instructionStart[instructions.length] = words.length;
	if (words.length > MAX_FUNCTION_INSTRUCTIONS) {
		throw new Error('function too long');
	}

	const code = new Uint8Array(words.length * INSTRUCTION_BYTES);
	const wordInstruction = new Uint32Array(words.length);
	const globalSlotRelocs: ProgramGlobalSlotReloc[] = [];
	for (let wordIndex = 0; wordIndex < words.length; wordIndex += 1) {
		const entry = words[wordIndex];
		let word = entry.word;
		if (entry.jumpTarget >= 0) {
			const j = instructionStart[entry.jumpTarget] - (wordIndex + 1);
			if (j < MIN_INSTRUCTION_J || j > MAX_INSTRUCTION_J) {
				throw new Error('control structure too long');
			}
			word = instructionAJ(word & 0xff, (word >>> 8) & 0xff, j);
		}
		if (entry.globalSlot >= 0) {
			const system = (entry.globalSlot & IR_SYSTEM_GLOBAL_SLOT) !== 0;
			globalSlotRelocs.push({ wordIndex, kind: system ? 'sys' : 'gl', objectSlot: entry.globalSlot & ~IR_SYSTEM_GLOBAL_SLOT });
		}
		writeInstructionWord(code, wordIndex, word);
		wordInstruction[wordIndex] = entry.instruction;
	}
	return {
		code,
		instructionStart,
		wordInstruction,
		constants,
		globalSlotRelocs,
		maxStack: frameSlots + scratchUsed,
	};
}
