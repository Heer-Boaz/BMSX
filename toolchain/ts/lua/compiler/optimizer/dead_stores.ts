import {
	buildBasicBlocks,
	buildBlockGraph,
	isSkipInstruction,
	remapInstructions,
} from '../control_flow';
import type { InstructionSet, OptimizationContext } from './index';
import { computeMaxRegister, isPureInstruction } from './instructions';
import {
	computeBlockLiveOut,
	visitInstructionDefs,
	visitInstructionUses,
} from './liveness';

type DeadStoreState = {
	live: Uint8Array;
	hasDefs: boolean;
	observed: boolean;
};

const observeAndKillDefinition = (state: DeadStoreState, register: number): void => {
	state.hasDefs = true;
	state.observed ||= state.live[register] !== 0;
	// An eliminated instruction has only dead definitions, so these clears
	// leave its incoming live set unchanged. Keep observation monotone even
	// if a register is visited more than once.
	state.live[register] = 0;
};

const markLiveUse = (live: Uint8Array, register: number): void => {
	live[register] = 1;
};

export const eliminateDeadStores = (
	set: InstructionSet,
	context: OptimizationContext,
): InstructionSet => {
	const { instructions, ranges } = set;
	const count = instructions.length;
	if (count === 0) {
		return set;
	}
	const maxRegister = computeMaxRegister(instructions);
	const blocks = buildBasicBlocks(instructions);
	const graph = buildBlockGraph(instructions, blocks);
	const resolveClosureCaptures = context.getClosureCaptures;
	const liveOut = computeBlockLiveOut(
		instructions,
		blocks,
		graph,
		maxRegister,
		resolveClosureCaptures,
	);
	const pinned = new Uint8Array(count);
	for (let index = 0; index + 1 < count; index += 1) {
		if (isSkipInstruction(instructions[index])) {
			pinned[index + 1] = 1;
		}
	}

	const keep = new Array<boolean>(count).fill(true);
	const backward: DeadStoreState = { live: liveOut[0], hasDefs: false, observed: false };
	let removed = 0;
	for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
		const block = blocks[blockIndex];
		const live = liveOut[blockIndex].slice();
		backward.live = live;
		for (let index = block.end - 1; index >= block.start; index -= 1) {
			const instruction = instructions[index];
			backward.hasDefs = false;
			backward.observed = false;
			visitInstructionDefs(instruction, maxRegister, backward, observeAndKillDefinition);
			if (pinned[index] === 0
				&& backward.hasDefs
				&& isPureInstruction(instruction)
				&& !backward.observed) {
				keep[index] = false;
				removed += 1;
				continue;
			}
			visitInstructionUses(
				instruction,
				maxRegister,
				resolveClosureCaptures,
				live,
				markLiveUse,
			);
		}
	}

	return removed === 0
		? set
		: remapInstructions(instructions, ranges, keep, true);
};
