import { NumericOperation, CallOperation } from './ir_opcode';
import { OpCode, opcodeCanSkip } from '../../../../machine/ts/spec/blua32/opcode';
import type { SourceRange } from '../source_range';
import type { Instruction, InstructionSet } from './optimizer';

export type Block = {
	start: number;
	end: number;
};

export const isJump = (instruction: Instruction): boolean =>
	instruction.op === OpCode.JMP
	|| instruction.op === OpCode.JAL;

export const isSkipInstruction = (instruction: Instruction): boolean => (instruction.op >= NumericOperation.Equal && instruction.op <= NumericOperation.LessEqual) || opcodeCanSkip(instruction.op as OpCode);

export const getJumpTarget = (instruction: Instruction): number => {
	if (instruction.target === null) {
		throw new Error('[ProgramOptimizer] Jump target is missing.');
	}
	return instruction.target;
};

export function visitBranchTargets(instruction: Instruction, visit: (target: number) => void): void {
	if (isJump(instruction)) visit(getJumpTarget(instruction));
	else if (instruction.op === OpCode.JREG) for (const target of instruction.branchTargets!) visit(target);
}

export function rewriteBranchTargets(instruction: Instruction, remap: (target: number) => number): void {
	if (isJump(instruction)) instruction.target = remap(getJumpTarget(instruction));
	else if (instruction.op === OpCode.JREG) instruction.branchTargets = instruction.branchTargets!.map(remap);
}

export const remapInstructions = (
	instructions: Instruction[],
	ranges: Array<SourceRange | null>,
	keep: boolean[],
	forwardRemovedTargets: boolean,
): InstructionSet => {
	const count = instructions.length;
	const indexMap = new Array<number>(count);
	let newIndex = 0;
	for (let i = 0; i < count; i += 1) {
		if (keep[i]) {
			indexMap[i] = newIndex;
			newIndex += 1;
		} else {
			indexMap[i] = -1;
		}
	}
	const forwardMap = new Array<number>(count);
	let nextKept = newIndex;
	for (let i = count - 1; i >= 0; i -= 1) {
		if (keep[i]) {
			nextKept = indexMap[i];
		}
		forwardMap[i] = nextKept;
	}

	const nextInstructions: Instruction[] = new Array(newIndex);
	const nextRanges: Array<SourceRange | null> = new Array(newIndex);
	const remapTarget = (target: number): number => {
		const mappedTarget = target === count
			? newIndex
			: (forwardRemovedTargets ? forwardMap[target] : indexMap[target]);
		if (mappedTarget < 0) throw new Error(`[ProgramOptimizer] Jump target ${target} was removed.`);
		return mappedTarget;
	};
	let writeIndex = 0;
	for (let i = 0; i < count; i += 1) {
		if (!keep[i]) {
			continue;
		}
		const instruction = instructions[i];
		rewriteBranchTargets(instruction, remapTarget);
		nextInstructions[writeIndex] = instruction;
		nextRanges[writeIndex] = ranges[i];
		writeIndex += 1;
	}
	return { instructions: nextInstructions, ranges: nextRanges };
};

/** Apply source-index removals and expansions before physical layout. A
 * hardware skip must bypass the entire replacement, not just its first row. */
export function applyInstructionExpansions(
	instructions: Instruction[], ranges: (SourceRange | null)[], keep: boolean[] | undefined,
	expansions: ReadonlyMap<Instruction, readonly Instruction[]> | undefined,
): InstructionSet {
	if (keep !== undefined) ({ instructions, ranges } = remapInstructions(instructions, ranges, keep, true));
	if (expansions === undefined) return { instructions, ranges };
	const starts = new Uint32Array(instructions.length + 1);
	const expanded: Instruction[] = [];
	const expandedRanges: (SourceRange | null)[] = [];
	const guards: { jump: Instruction; next: number }[] = [];
	for (let i = 0; i < instructions.length; ++i) {
		starts[i] = expanded.length;
		const row = instructions[i];
		const words = expansions.get(row);
		if (words === undefined) expanded.push(row);
		else {
			if (i > 0 && isSkipInstruction(instructions[i - 1])) {
				const enter: Instruction = {
					op: OpCode.JMP, a: 0, b: 0, c: 0, rkMask: 0, format: 'AsBx', target: expanded.length + 2,
				};
				const skip: Instruction = { ...enter };
				expanded.push(enter, skip);
				guards.push({ jump: skip, next: i + 1 });
			}
			const first = expanded.length;
			for (const word of words) rewriteBranchTargets(word, target => first + target);
			expanded.push(...words);
		}
		while (expandedRanges.length < expanded.length) expandedRanges.push(ranges[i]);
	}
	starts[instructions.length] = expanded.length;
	for (const row of instructions) rewriteBranchTargets(row, target => starts[target]);
	for (const { jump, next } of guards) jump.target = starts[next];
	return { instructions: expanded, ranges: expandedRanges };
}

export const buildBasicBlocks = (instructions: readonly Instruction[]): Block[] => {
	const count = instructions.length;
	if (count === 0) {
		return [];
	}
	const leaders = new Set<number>();
	leaders.add(0);
	const addJumpLeader = (instruction: Instruction): void => {
		const target = instruction.target;
		if (target !== null && target < count) {
			leaders.add(target);
		}
	};
	for (let i = 0; i < count; i += 1) {
		const instruction = instructions[i];
		const next = i + 1;
		const nextNext = i + 2;
		switch (instruction.op) {
			case OpCode.JMP:
			case OpCode.JAL:
				addJumpLeader(instruction);
				if (next < count) {
					leaders.add(next);
				}
				break;
			case OpCode.JREG:
				for (const target of instruction.branchTargets!) if (target < count) leaders.add(target);
				if (next < count) leaders.add(next);
				break;
			case CallOperation.Return:
			case OpCode.RFE:
				if (next < count) {
					leaders.add(next);
				}
				break;
			case NumericOperation.Equal:
			case NumericOperation.Less:
			case NumericOperation.LessEqual:
			case OpCode.IEQ: case OpCode.ILT: case OpCode.ILE: case OpCode.LTU:
			case OpCode.LEU:
			case OpCode.FEQ:
			case OpCode.FLT:
			case OpCode.FLE:
				if (next < count) {
					leaders.add(next);
				}
				if (nextNext < count) {
					leaders.add(nextNext);
				}
				break;
			default:
				break;
		}
	}
	const sorted = Array.from(leaders).sort((a, b) => a - b);
	const blocks: Block[] = [];
	for (let i = 0; i < sorted.length; i += 1) {
		const start = sorted[i];
		const end = i + 1 < sorted.length ? sorted[i + 1] : count;
		if (start < end) {
			blocks.push({ start, end });
		}
	}
	return blocks;
};

export type BlockGraph = {
	blockForIndex: number[];
	predecessors: number[][];
	successors: number[][];
};

export const buildBlockGraph = (instructions: readonly Instruction[], blocks: Block[]): BlockGraph => {
	const count = instructions.length;
	const blockCount = blocks.length;
	const blockForIndex = new Array<number>(count);
	for (let i = 0; i < blockCount; i += 1) {
		const block = blocks[i];
		for (let index = block.start; index < block.end; index += 1) {
			blockForIndex[index] = i;
		}
	}
	const successors: number[][] = new Array(blockCount);
	const predecessors: number[][] = new Array(blockCount);
	for (let i = 0; i < blockCount; i += 1) {
		successors[i] = [];
		predecessors[i] = [];
	}

	const addSuccessor = (blockIndex: number, targetIndex: number): void => {
		const list = successors[blockIndex];
		for (let i = 0; i < list.length; i += 1) {
			if (list[i] === targetIndex) {
				return;
			}
		}
		list.push(targetIndex);
	};
	const addIndexSuccessor = (blockIndex: number, instructionIndex: number): void => {
		if (instructionIndex < count) {
			addSuccessor(blockIndex, blockForIndex[instructionIndex]);
		}
	};

	for (let blockIndex = 0; blockIndex < blockCount; blockIndex += 1) {
		const block = blocks[blockIndex];
		const lastIndex = block.end - 1;
		if (lastIndex < 0 || lastIndex >= count) {
			continue;
		}
		const instruction = instructions[lastIndex];
		const nextIndex = lastIndex + 1;
		const nextNextIndex = lastIndex + 2;
		switch (instruction.op) {
			case CallOperation.Return:
			case OpCode.RFE:
				break;
			case OpCode.JMP:
			case OpCode.JAL:
				addIndexSuccessor(blockIndex, getJumpTarget(instruction));
				break;
			case OpCode.JREG:
				for (const target of instruction.branchTargets!) addIndexSuccessor(blockIndex, target);
				break;
			case NumericOperation.Equal:
			case NumericOperation.Less:
			case NumericOperation.LessEqual:
			case OpCode.IEQ: case OpCode.ILT: case OpCode.ILE: case OpCode.LTU:
			case OpCode.LEU:
			case OpCode.FEQ:
			case OpCode.FLT:
			case OpCode.FLE:
				addIndexSuccessor(blockIndex, nextIndex);
				addIndexSuccessor(blockIndex, nextNextIndex);
				break;
			default:
				addIndexSuccessor(blockIndex, nextIndex);
				break;
		}
	}

	for (let blockIndex = 0; blockIndex < blockCount; blockIndex += 1) {
		const nextBlocks = successors[blockIndex];
		for (let i = 0; i < nextBlocks.length; i += 1) {
			predecessors[nextBlocks[i]].push(blockIndex);
		}
	}

	return { blockForIndex, predecessors, successors };
};
