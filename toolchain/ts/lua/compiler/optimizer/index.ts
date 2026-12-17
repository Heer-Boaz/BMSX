import { OpCode, ValueMoveKind } from '../../../../../machine/ts/spec/blua32/opcode';
import type { SourceRange } from '../../source_range';
import type { InlineCallSite, ProgramReferenceValue } from '../program';
import type { ClosureUpvalueResolver } from './liveness';
import { eliminateDeadStores } from './dead_stores';
import { getJumpTarget, isJump, isSkipInstruction, remapInstructions } from '../control_flow';

export type InstructionFormat = 'ABC' | 'ABx' | 'AsBx';

/** C of JMPIF/JMPIFNOT: the branch copies B to A (ISTC/ISFC). A falls through
 * either dead (a definition) or with its old value (a read and a definition). */
export const JUMP_COPY_DEFINES = 1;
export const JUMP_COPY_KEEPS = 2;

export type Instruction = {
	op: OpCode;
	a: number;
	b: number;
	c: number;
	disp?: number;
	format: InstructionFormat;
	rkMask: number;
	target: number | null;
	mayCallBuiltin?: boolean;
	/** An open consumer (CALL or CALLT with B 0, RET with B 0): the fixed values below the open
	 * ones, known where it is emitted (lj_parse.c: the operand of CALLM, CALLMT and RETM). */
	fixed?: number;
	symbolicReloc?:
		| { kind: 'module_init'; symbol: string }
		// A function value or a ROM table, not a CLOSURE: the linker writes it into the constant pool.
		| ProgramReferenceValue;
	statementRange?: SourceRange;
	inlineCallSites?: ReadonlyArray<InlineCallSite>;
};

export type OptimizationLevel = 0 | 1 | 2 | 3;

export type InstructionSet = {
	instructions: Instruction[];
	ranges: Array<SourceRange | null>;
};

const removeNoOps = (set: InstructionSet): InstructionSet => {
	const { instructions, ranges } = set;
	const count = instructions.length;
	let removed = 0;
	const pinned = new Array<boolean>(count).fill(false);
	for (let i = 0; i + 1 < count; i += 1) {
		if (isSkipInstruction(instructions[i])) {
			pinned[i + 1] = true;
		}
	}
	const keep = new Array<boolean>(count).fill(true);
	for (let i = 0; i < count; i += 1) {
		if (pinned[i]) {
			continue;
		}
		const instruction = instructions[i];
		if (instruction.op === OpCode.MOV && instruction.c === ValueMoveKind.Copy && instruction.a === instruction.b) {
			keep[i] = false;
			removed += 1;
			continue;
		}
		if (instruction.op === OpCode.JMP && getJumpTarget(instruction) === i + 1) {
			keep[i] = false;
			removed += 1;
		}
	}
	if (removed === 0) {
		return set;
	}
	return remapInstructions(instructions, ranges, keep, true);
};

const resolveJumpTarget = (target: number, instructions: Instruction[]): number => {
	let current = target;
	const visited = new Set<number>();
	while (current >= 0 && current < instructions.length) {
		if (visited.has(current)) {
			break;
		}
		visited.add(current);
		const instruction = instructions[current];
		if (instruction.op !== OpCode.JMP) {
			break;
		}
		const nextTarget = getJumpTarget(instruction);
		if (nextTarget === current) {
			break;
		}
		current = nextTarget;
	}
	return current;
};
const threadJumps = (set: InstructionSet): InstructionSet => {
	const { instructions } = set;
	for (let i = 0; i < instructions.length; i += 1) {
		const instruction = instructions[i];
		if (!isJump(instruction)) {
			continue;
		}
		const target = getJumpTarget(instruction);
		if (target >= instructions.length) {
			continue;
		}
		const resolved = resolveJumpTarget(target, instructions);
		if (resolved !== target) {
			instruction.target = resolved;
		}
	}
	return set;
};

const pushWorklistCandidate = (worklist: number[], target: number, instructionCount: number): void => {
	if (target < instructionCount) {
		worklist.push(target);
	}
};

const removeUnreachable = (set: InstructionSet): InstructionSet => {
	const { instructions, ranges } = set;
	const count = instructions.length;
	if (count === 0) {
		return set;
	}
	const reachable = new Array<boolean>(count).fill(false);
	const worklist: number[] = [0];
	while (worklist.length > 0) {
		const index = worklist.pop()!;
		if (index < 0 || index >= count || reachable[index]) {
			continue;
		}
		reachable[index] = true;
		const instruction = instructions[index];
		switch (instruction.op) {
			case OpCode.CALLT:
			case OpCode.RET:
			case OpCode.RFE:
				break;
			case OpCode.JMP: case OpCode.UCLO:
			case OpCode.ISNEXT: {
				pushWorklistCandidate(worklist, getJumpTarget(instruction), count);
				break;
			}
			case OpCode.FORPREP:
			case OpCode.FORLOOP:
			case OpCode.ITERL:
			case OpCode.JMPIF:
			case OpCode.JMPIFNOT: {
				pushWorklistCandidate(worklist, getJumpTarget(instruction), count);
				pushWorklistCandidate(worklist, index + 1, count);
				break;
			}
			case OpCode.EQ:
			case OpCode.LT:
			case OpCode.LE: {
				if (index + 1 < count) {
					worklist.push(index + 1);
				}
				if (index + 2 < count) {
					worklist.push(index + 2);
				}
				break;
			}
			default:
				if (index + 1 < count) {
					worklist.push(index + 1);
				}
				break;
		}
	}
	let removed = 0;
	const keep = new Array<boolean>(count);
	for (let i = 0; i < count; i += 1) {
		keep[i] = reachable[i];
		if (!reachable[i]) {
			removed += 1;
		}
	}
	if (removed === 0) {
		return set;
	}
	return remapInstructions(instructions, ranges, keep, false);
};

const cleanupControlFlow = (set: InstructionSet): InstructionSet => {
	let current = removeNoOps(set);
	current = threadJumps(current);
	current = removeUnreachable(current);
	return removeNoOps(current);
};

export const optimizeInstructions = (
	instructions: Instruction[],
	ranges: Array<SourceRange | null>,
	level: OptimizationLevel,
	resolveClosure: ClosureUpvalueResolver,
): InstructionSet => {
	const current = cleanupControlFlow({ instructions, ranges });
	if (level === 1) return current;
	return eliminateDeadStores(current, resolveClosure);
};
