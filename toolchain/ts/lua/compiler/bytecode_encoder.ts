import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import {
	Bc,
	BC_ARITH_OPERATIONS,
	BC_LOAD_FIRST,
	BC_STORE_FIRST,
	tnewOperand,
} from '../../../../machine/ts/spec/blua32/bytecode';
import {
	INSTRUCTION_BYTES,
	MAX_FUNCTION_SLOTS,
	MAX_INSTRUCTION_C,
	MAX_INSTRUCTION_D,
	MAX_INSTRUCTION_J,
	MAX_INSTRUCTION_SD,
	MIN_INSTRUCTION_J,
	MIN_INSTRUCTION_SD,
	instructionABC,
	instructionAD,
	instructionAJ,
	instructionASD,
	writeInstructionWord,
} from '../../../../machine/ts/spec/blua32/instruction_format';
import { ValueTag } from '../../../../machine/ts/spec/blua32/value';
import type { ProgramConstant, ProgramFunctionConstant } from './program';
import type { ProgramGlobalSlotReloc } from './program_object';
import type { Instruction } from './optimizer';
import { compileError } from '../errors';
import type { SourceRange } from '../source_range';

/** IR tag on a GETGL/SETGL slot operand: the slot names a system global. */
export const IR_SYSTEM_GLOBAL_SLOT = 1 << 16;

const RK_B = 1;
const RK_C = 2;

export type EncodedFunction = {
	/** bc[0] is the function header. */
	code: Uint8Array;
	/** First word of each IR instruction, its operand loads included; [length] = word count. */
	instructionStart: number[];
	/** IR instruction of each word; the header belongs to the first. */
	wordInstruction: Uint32Array;
	/** Collectable constants (lj_obj.h kgc): strings, prototypes and table templates. */
	kgc: ProgramFunctionConstant[];
	/** Value constants (kn): numbers, ROM functions, builtins and ROM tables. */
	kn: ProgramFunctionConstant[];
	globalSlotRelocs: ProgramGlobalSlotReloc[];
	maxStack: number;
};

type Word = { instruction: number; word: number; jumpTarget: number; globalSlot: number };

function functionConstantKey(constant: ProgramFunctionConstant): string {
	switch (constant.kind) {
		case 'value': return `v${constant.constIndex}`;
		case 'integer': return `i${constant.value}`;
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

// A function value or a ROM table: KNUM of the linked Value itself.
function isFunctionValueLoad(instruction: Instruction): boolean {
	const reloc = instruction.symbolicReloc;
	return reloc !== undefined && reloc.kind !== 'module_init';
}

// LOADK with another symbolic target is the IR's static function load (FNEW).
function isClosureLoad(instruction: Instruction): boolean {
	return instruction.op === OpCode.CLOSURE
		|| (instruction.op === OpCode.LOADK && instruction.symbolicReloc !== undefined && !isFunctionValueLoad(instruction));
}

function isRkConstant(instruction: Instruction, operand: number): boolean {
	const value = operand === RK_B ? instruction.b : instruction.c;
	return (instruction.rkMask & operand) !== 0 && value < 0;
}

function isCompare(op: OpCode): boolean {
	return op === OpCode.EQ || op === OpCode.LT || op === OpCode.LE;
}

function isArithmetic(op: OpCode): boolean {
	return BC_ARITH_OPERATIONS.includes(op);
}

/**
 * Encodes one function's IR into executable BLua32 words (`bytecode.ts`) and
 * its split constant arrays, as `lj_parse.c` does for a LuaJIT prototype.
 * bc[0] is FUNCF or FUNCV. Constants in 8-bit operand positions get the lowest
 * indices (`TGETS`/`ADDVN` C). An operand the word cannot hold is loaded into
 * a scratch register above the frame first (`expr_toanyreg`), so jumps into
 * that instruction land on its first operand load. A comparison and a truth
 * test are followed by the JMP they take (`bcemit_branch`).
 */
/** Registers above the frame that load the operands an instruction cannot hold in place: two at most. */
export const OPERAND_SCRATCH_SLOTS = 2;
/** The registers a frame may use, so that its operand scratch stays within the ISA's limit. */
export const MAX_FRAME_SLOTS = MAX_FUNCTION_SLOTS - OPERAND_SCRATCH_SLOTS;

export function encodeFunctionBytecode(
	instructions: ReadonlyArray<Instruction>,
	/** The syntax of each instruction: a limit an instruction passes is refused there. */
	ranges: ReadonlyArray<SourceRange | null>,
	frameSlots: number,
	constPool: ReadonlyArray<ProgramConstant>,
	isVararg: boolean,
	numParams: number,
): EncodedFunction {
	const kgc: ProgramFunctionConstant[] = [], kn: ProgramFunctionConstant[] = [];
	const indexByKey = new Map<string, number>();
	let current = 0; // The instruction whose constants are being interned.
	const intern = (list: ProgramFunctionConstant[], constant: ProgramFunctionConstant): number => {
		const key = functionConstantKey(constant);
		let index = indexByKey.get(key);
		if (index === undefined) {
			index = list.length;
			if (index > MAX_INSTRUCTION_D) {
				throw compileError('constant-limit', `This function has more than ${MAX_INSTRUCTION_D + 1} constants of this kind.`, ranges[current]!);
			}
			list.push(constant);
			indexByKey.set(key, index);
		}
		return index;
	};
	const rkConstIndex = (operand: number): number => -operand - 1;
	const isString = (constIndex: number): boolean => typeof constPool[constIndex] === 'string';
	const isNumber = (constIndex: number): boolean => {
		const value = constPool[constIndex];
		return value !== null && typeof value === 'object';
	};
	const str = (constIndex: number): number => intern(kgc, { kind: 'value', constIndex });
	const num = (constIndex: number): number => intern(kn, { kind: 'value', constIndex });
	// The literal C of a shift by an integer constant 0..31 (SHLI..SARI) or of a
	// floor division by an integer constant 2^C (IDIVP2); otherwise -1.
	const literalCount = (instruction: Instruction): number => {
		const op = instruction.op;
		if ((op !== OpCode.FLOORDIV && (op < OpCode.SHL || op > OpCode.SAR)) || !isRkConstant(instruction, RK_C)) return -1;
		const value = constPool[rkConstIndex(instruction.c)];
		if (value === null || typeof value !== 'object' || value.kind !== 'integer') return -1;
		const word = value.word | 0;
		if (op !== OpCode.FLOORDIV) return word >= 0 && word < 32 ? word : -1;
		return word > 0 && (word & (word - 1)) === 0 ? 31 - Math.clz32(word) : -1;
	};
	const pri = (constIndex: number): number => {
		const value = constPool[constIndex];
		return value === null ? ValueTag.Nil : value === false ? ValueTag.False : ValueTag.True;
	};

	// 8-bit positions first, in first use order (lj_parse.c keeps no other order).
	for (; current < instructions.length; current += 1) {
		const instruction = instructions[current];
		const op = instruction.op;
		if (op === OpCode.GETFIELD || op === OpCode.SELF) {
			str(instruction.c);
		} else if (op === OpCode.SETFIELD) {
			str(instruction.b);
		} else if (op === OpCode.GETT) {
			if (isRkConstant(instruction, RK_C) && isString(rkConstIndex(instruction.c))) str(rkConstIndex(instruction.c));
		} else if (op === OpCode.SETT) {
			if (isRkConstant(instruction, RK_B) && isString(rkConstIndex(instruction.b))) str(rkConstIndex(instruction.b));
		} else if (isArithmetic(op) && literalCount(instruction) < 0) {
			const bConst = isRkConstant(instruction, RK_B), cConst = isRkConstant(instruction, RK_C);
			if (cConst !== bConst) {
				const constIndex = rkConstIndex(cConst ? instruction.c : instruction.b);
				if (isNumber(constIndex)) num(constIndex);
			}
		}
	}

	const scratchBase = frameSlots;
	let scratchUsed = 0;
	const words: Word[] = [];
	const instructionStart = new Array<number>(instructions.length + 1);
	const emit = (instruction: number, word: number, jumpTarget = -1, globalSlot = -1): void => {
		words.push({ instruction, word, jumpTarget, globalSlot });
	};
	// The header's A is patched with the final frame size.
	emit(0, instructionAD(isVararg ? Bc.FUNCV : Bc.FUNCF, 0, 0));
	for (let index = 0; index < instructions.length; index += 1) {
		const instruction = instructions[index];
		const { op, a, b, c } = instruction;
		current = index;
		instructionStart[index] = words.length;
		let scratch = 0;
		const temp = (): number => {
			const slot = scratchBase + scratch;
			scratch += 1;
			return slot;
		};
		// expr_toreg of a constant: KSTR, KNUM or KPRI by its type.
		const loadInto = (slot: number, constIndex: number): void => {
			if (isString(constIndex)) emit(index, instructionAD(Bc.KSTR, slot, str(constIndex)));
			else if (isNumber(constIndex)) emit(index, instructionAD(Bc.KNUM, slot, num(constIndex)));
			else emit(index, instructionAD(Bc.KPRI, slot, pri(constIndex)));
		};
		const load = (constIndex: number): number => {
			const slot = temp();
			loadInto(slot, constIndex);
			return slot;
		};
		const operandRegister = (operand: number, rk: number): number =>
			isRkConstant(instruction, rk) ? load(rkConstIndex(operand)) : operand;
		// A constant of the given kind at an 8-bit position, or -1.
		const shortStr = (constIndex: number): number => {
			if (!isString(constIndex)) return -1;
			const k = str(constIndex);
			return k <= MAX_INSTRUCTION_C ? k : -1;
		};
		const shortNum = (constIndex: number): number => {
			if (!isNumber(constIndex)) return -1;
			const k = num(constIndex);
			return k <= MAX_INSTRUCTION_C ? k : -1;
		};
		const branch = (target: number): void => emit(index, instructionAD(Bc.JMP, 0, 0), target);

		const count = literalCount(instruction);
		if (isClosureLoad(instruction)) {
			emit(index, instructionAD(Bc.FNEW, a, intern(kgc, closureConstant(instruction))));
		} else if (count >= 0) {
			const bc = op === OpCode.FLOORDIV ? Bc.IDIVP2 : Bc.SHLI + op - OpCode.SHL;
			emit(index, instructionABC(bc, a, operandRegister(b, RK_B), count));
		} else if (isArithmetic(op)) {
			const variant = BC_ARITH_OPERATIONS.indexOf(op);
			const bConst = isRkConstant(instruction, RK_B), cConst = isRkConstant(instruction, RK_C);
			const right = cConst && !bConst ? shortNum(rkConstIndex(c)) : -1;
			const left = bConst && !cConst ? shortNum(rkConstIndex(b)) : -1;
			if (right >= 0) emit(index, instructionABC(Bc.ADDVN + variant, a, b, right));
			else if (left >= 0) emit(index, instructionABC(Bc.ADDNV + variant, a, c, left));
			else {
				const leftRegister = operandRegister(b, RK_B);
				emit(index, instructionABC(Bc.ADDVV + variant, a, leftRegister, operandRegister(c, RK_C)));
			}
		} else if (isCompare(op)) {
			// IR: skip the successor unless the comparison equals A. A successor JMP
			// is the comparison's own branch; any other successor is jumped over.
			const fused = instructions[index + 1].op === OpCode.JMP;
			const taken = fused ? a !== 0 : a === 0;
			const bConst = isRkConstant(instruction, RK_B), cConst = isRkConstant(instruction, RK_C);
			if (op === OpCode.EQ && bConst !== cConst) {
				const constIndex = rkConstIndex(bConst ? b : c), variable = bConst ? c : b;
				if (isString(constIndex)) emit(index, instructionAD(taken ? Bc.ISEQS : Bc.ISNES, variable, str(constIndex)));
				else if (isNumber(constIndex)) emit(index, instructionAD(taken ? Bc.ISEQN : Bc.ISNEN, variable, num(constIndex)));
				else emit(index, instructionAD(taken ? Bc.ISEQP : Bc.ISNEP, variable, pri(constIndex)));
			} else {
				const left = operandRegister(b, RK_B), right = operandRegister(c, RK_C);
				const bc = op === OpCode.EQ ? (taken ? Bc.ISEQV : Bc.ISNEV)
					: op === OpCode.LT ? (taken ? Bc.ISLT : Bc.ISGE) : (taken ? Bc.ISLE : Bc.ISGT);
				emit(index, instructionAD(bc, left, right));
			}
			if (!fused) branch(index + 2);
		} else {
			switch (op) {
				case OpCode.MOV: emit(index, instructionAD(Bc.MOV, a, b)); break;
				case OpCode.LOADK:
					if (isFunctionValueLoad(instruction)) emit(index, instructionAD(Bc.KNUM, a, intern(kn, closureConstant(instruction))));
					else loadInto(a, b);
					break;
				case OpCode.KSMI:
					if (b < MIN_INSTRUCTION_SD || b > MAX_INSTRUCTION_SD) {
						throw new Error(`[BytecodeEncoder] KSMI operand exceeds range: ${b}`);
					}
					emit(index, instructionASD(Bc.KSHORT, a, b));
					break;
				case OpCode.KBOOL: emit(index, instructionAD(Bc.KPRI, a, b !== 0 ? ValueTag.True : ValueTag.False)); break;
				case OpCode.LOADNIL:
					emit(index, b === 1 ? instructionAD(Bc.KPRI, a, ValueTag.Nil)
						: instructionAD(Bc.KNIL, a, a + b - 1));
					break;
				case OpCode.LOADKR: emit(index, instructionAD(Bc.MOVIS, a, b)); break;
				case OpCode.GETGL:
				case OpCode.SETGL: {
					const system = (b & IR_SYSTEM_GLOBAL_SLOT) !== 0;
					const slot = b & ~IR_SYSTEM_GLOBAL_SLOT;
					if (slot > MAX_INSTRUCTION_D) {
						throw compileError('global-limit', `The program has more than ${MAX_INSTRUCTION_D + 1} global names.`, ranges[index]!);
					}
					const bc = op === OpCode.GETGL ? (system ? Bc.GETSGL : Bc.GETGL) : (system ? Bc.SETSGL : Bc.SETGL);
					emit(index, instructionAD(bc, a, slot), -1, b);
					break;
				}
				case OpCode.GETUP: emit(index, instructionAD(Bc.UGET, a, b)); break;
				case OpCode.SETUP:
					if (isRkConstant(instruction, RK_C)) {
						const constIndex = rkConstIndex(c);
						if (isString(constIndex)) emit(index, instructionAD(Bc.USETS, b, str(constIndex)));
						else if (isNumber(constIndex)) emit(index, instructionAD(Bc.USETN, b, num(constIndex)));
						else emit(index, instructionAD(Bc.USETP, b, pri(constIndex)));
					} else emit(index, instructionAD(Bc.USETV, b, a));
					break;
				case OpCode.GETT: {
					const key = isRkConstant(instruction, RK_C) ? shortStr(rkConstIndex(c)) : -1;
					emit(index, key >= 0 ? instructionABC(Bc.TGETS, a, b, key)
						: instructionABC(Bc.TGETV, a, b, operandRegister(c, RK_C)));
					break;
				}
				case OpCode.GETFIELD: {
					const key = shortStr(c);
					emit(index, key >= 0 ? instructionABC(Bc.TGETS, a, b, key)
						: instructionABC(Bc.TGETV, a, b, load(c)));
					break;
				}
				case OpCode.GETI: emit(index, instructionABC(Bc.TGETB, a, b, c)); break;
				case OpCode.SELF: {
					// R(A+1) = R(B); R(A) = R(A+1)[K] (lj_parse.c bcemit_method).
					emit(index, instructionAD(Bc.MOV, a + 1, b));
					const key = shortStr(c);
					emit(index, key >= 0 ? instructionABC(Bc.TGETS, a, a + 1, key)
						: instructionABC(Bc.TGETV, a, a + 1, load(c)));
					break;
				}
				// TSETx A,B,C: B[C] = A.
				case OpCode.SETT: {
					const value = operandRegister(c, RK_C);
					const key = isRkConstant(instruction, RK_B) ? shortStr(rkConstIndex(b)) : -1;
					emit(index, key >= 0 ? instructionABC(Bc.TSETS, value, a, key)
						: instructionABC(Bc.TSETV, value, a, operandRegister(b, RK_B)));
					break;
				}
				case OpCode.SETFIELD: {
					const value = operandRegister(c, RK_C);
					const key = shortStr(b);
					emit(index, key >= 0 ? instructionABC(Bc.TSETS, value, a, key)
						: instructionABC(Bc.TSETV, value, a, load(b)));
					break;
				}
				case OpCode.SETI: emit(index, instructionABC(Bc.TSETB, operandRegister(c, RK_C), a, b)); break;
				case OpCode.NEWT:
					emit(index, instructionAD(Bc.TNEW, a, tnewOperand(b, c === 0 ? 0 : 32 - Math.clz32(Math.max(c, 2) - 1))));
					break;
				case OpCode.TDUP: emit(index, instructionAD(Bc.TDUP, a, intern(kgc, { kind: 'template', templateIndex: b }))); break;
				case OpCode.SETLIST:
					// TSETM A,D: the MULTRES values from A go into table A-1 from array index kn(D).
					emit(index, instructionAD(Bc.TSETM, a + 1, intern(kn, { kind: 'integer', value: b + 1 })));
					break;
				case OpCode.UNM: emit(index, instructionAD(Bc.UNM, a, b)); break;
				case OpCode.NOT: emit(index, instructionAD(Bc.NOT, a, b)); break;
				case OpCode.LEN: emit(index, instructionAD(Bc.LEN, a, b)); break;
				case OpCode.BNOT: emit(index, instructionAD(Bc.BNOT, a, b)); break;
				case OpCode.POW: case OpCode.BAND: case OpCode.BOR: case OpCode.BXOR:
				case OpCode.SHL: case OpCode.SHR: case OpCode.SAL: case OpCode.SAR: {
					// POW..SAR keep the OpCode order.
					const bc = Bc.POW + op - OpCode.POW;
					const left = operandRegister(b, RK_B);
					emit(index, instructionABC(bc, a, left, operandRegister(c, RK_C)));
					break;
				}
				// CAT A,B,C concatenates the range B..C.
				case OpCode.CONCAT: emit(index, instructionABC(Bc.CAT, a, b, b + c - 1)); break;
				case OpCode.JMPIF:
				case OpCode.JMPIFNOT:
					if (instruction.target === null) {
						throw new Error('[BytecodeEncoder] Unpatched jump instruction.');
					}
					// The copying form: ISTC/ISFC A,D copies D to A when it branches.
					if (c !== 0) emit(index, instructionAD(op === OpCode.JMPIF ? Bc.ISTC : Bc.ISFC, a, b));
					else emit(index, instructionAD(op === OpCode.JMPIF ? Bc.IST : Bc.ISF, 0, a));
					branch(instruction.target);
					break;
				case OpCode.JMP: case OpCode.UCLO:
				case OpCode.FORPREP:
				case OpCode.FORLOOP:
				case OpCode.ISNEXT:
				case OpCode.ITERL: {
					if (instruction.target === null) {
						throw new Error('[BytecodeEncoder] Unpatched jump instruction.');
					}
					const bc = op === OpCode.JMP ? Bc.JMP : op === OpCode.UCLO ? Bc.UCLO
						: op === OpCode.FORPREP ? Bc.FORI : op === OpCode.FORLOOP ? Bc.FORL : op === OpCode.ISNEXT ? Bc.ISNEXT : Bc.ITERL;
					emit(index, instructionAD(bc, a, 0), instruction.target);
					break;
				}
				// As CALL: B results + 1, C arguments + 1.
				case OpCode.ITERN: emit(index, instructionABC(Bc.ITERN, a, c, b)); break;
				case OpCode.CALLT:
					emit(index, b === 0 ? instructionAD(Bc.CALLMT, a, instruction.fixed!)
						: instructionAD(Bc.CALLT, a, b));
					// lparser.c retstat: only a C target can need the resume RETURN.
					if (instruction.mayCallBuiltin) emit(index, instructionAD(Bc.RETM, a, 0));
					break;
				// CALL A,B,C: B results + 1 (0: MULTRES), C arguments + 1. CALLM: C fixed arguments.
				case OpCode.CALL:
					emit(index, b === 0 ? instructionABC(Bc.CALLM, a, c, instruction.fixed!)
						: instructionABC(Bc.CALL, a, c, b));
					break;
				case OpCode.RET:
					emit(index, b === 0 ? instructionAD(Bc.RETM, a, instruction.fixed!)
						: instructionAD(b === 1 ? Bc.RET0 : b === 2 ? Bc.RET1 : Bc.RET, a, b));
					break;
				// VARG A,B,C: B results + 1 (0: MULTRES), C the fixed parameter count.
				case OpCode.VARARG: emit(index, instructionABC(Bc.VARG, a, b, numParams)); break;
				case OpCode.TBC: emit(index, instructionAD(Bc.TBC, a, 0)); break;
				case OpCode.ERRNNIL: emit(index, instructionAD(Bc.ERRNNIL, a, 0)); break;
				case OpCode.LOAD_MEM_D:
				case OpCode.STORE_MEM_D: {
					const disp = instruction.disp ?? 0;
					if (disp < 0 || disp > MAX_INSTRUCTION_C) {
						throw new Error(`[BytecodeEncoder] Displacement operand exceeds range: ${disp}`);
					}
					const first = op === OpCode.LOAD_MEM_D ? BC_LOAD_FIRST : BC_STORE_FIRST;
					emit(index, instructionABC(first + c, a, b, disp));
					break;
				}
				case OpCode.STORE_MEM_WORDS: emit(index, instructionABC(Bc.STWORDS, a, b, c)); break;
				case OpCode.MFC0: emit(index, instructionAD(Bc.MFC0, a, b)); break;
				case OpCode.MTC0: emit(index, instructionAD(Bc.MTC0, a, b)); break;
				case OpCode.RFE: emit(index, instructionAD(Bc.RFE, 0, 0)); break;
				case OpCode.HALT: emit(index, instructionAD(Bc.HALT, 0, 0)); break;
				default:
					throw new Error(`[BytecodeEncoder] Unsupported operation ${op}.`);
			}
		}
		scratchUsed = Math.max(scratchUsed, scratch);
	}
	instructionStart[instructions.length] = words.length;
	// The compiler keeps a frame within MAX_FRAME_SLOTS, so its scratch stays within the ISA's limit.
	const maxStack = frameSlots + scratchUsed;
	words[0].word = instructionAD(isVararg ? Bc.FUNCV : Bc.FUNCF, maxStack, 0);

	const code = new Uint8Array(words.length * INSTRUCTION_BYTES);
	const wordInstruction = new Uint32Array(words.length);
	const globalSlotRelocs: ProgramGlobalSlotReloc[] = [];
	for (let wordIndex = 0; wordIndex < words.length; wordIndex += 1) {
		const entry = words[wordIndex];
		let word = entry.word;
		if (entry.jumpTarget >= 0) {
			const j = instructionStart[entry.jumpTarget] - (wordIndex + 1);
			if (j < MIN_INSTRUCTION_J || j > MAX_INSTRUCTION_J) {
				throw compileError('jump-distance', 'This control structure is too long for a jump to cross.', ranges[entry.instruction]!);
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
	return { code, instructionStart, wordInstruction, kgc, kn, globalSlotRelocs, maxStack };
}
