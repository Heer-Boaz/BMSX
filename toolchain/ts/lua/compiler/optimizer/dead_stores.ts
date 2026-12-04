import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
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
	computeBlockOpenUpvaluesIn,
	visitInstructionDefs,
	visitInstructionOpenUpvalueRegisters,
	visitInstructionUses,
} from './liveness';

type FirstOpenState = {
	index: number;
	registers: Int32Array;
};

const recordFirstOpen = (state: FirstOpenState, register: number): void => {
	if (state.registers[register] > state.index) {
		state.registers[register] = state.index;
	}
};

type DeadStoreState = {
	index: number;
	live: Uint8Array;
	firstOpen: Int32Array;
	hasDefs: boolean;
	observed: boolean;
	killDefs: boolean;
};

const observeAndKillDefinition = (state: DeadStoreState, register: number): void => {
	state.hasDefs = true;
	state.observed ||= state.live[register] !== 0 || state.firstOpen[register] <= state.index;
	// An eliminated instruction has only dead definitions, so these clears
	// leave its incoming live set unchanged. Keep observation monotone even
	// if a register is visited more than once.
	if (state.killDefs) state.live[register] = 0;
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
	const registerCount = maxRegister + 1;
	const blocks = buildBasicBlocks(instructions);
	const graph = buildBlockGraph(instructions, blocks);
	const resolveClosureUpvalues = context.getClosureUpvalues;
	const liveOut = computeBlockLiveOut(
		instructions,
		blocks,
		graph,
		maxRegister,
		resolveClosureUpvalues,
	);
	const openIn = computeBlockOpenUpvaluesIn(
		instructions,
		blocks,
		graph,
		maxRegister,
		resolveClosureUpvalues,
		context.retainedCaptureSlots,
	);
	// A CLOSURE makes every in-stack capture live at this instruction and leaves
	// later writes externally observable until a closing jump or frame return.
	const pinned = new Uint8Array(count);
	for (let index = 0; index + 1 < count; index += 1) {
		if (isSkipInstruction(instructions[index])) {
			pinned[index + 1] = 1;
		}
	}

	const keep = new Array<boolean>(count).fill(true);
	const firstOpen = new Int32Array(registerCount);
	const firstOpenState: FirstOpenState = { index: 0, registers: firstOpen };
	const backward: DeadStoreState = { index: 0, live: liveOut[0], firstOpen, hasDefs: false, observed: false, killDefs: true };
	let removed = 0;
	for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
		const block = blocks[blockIndex];
		firstOpen.fill(count);
		const incomingOpen = openIn[blockIndex];
		for (let register = 0; register < registerCount; register += 1) {
			if (incomingOpen[register] !== 0) {
				firstOpen[register] = block.start;
			}
		}
		for (let index = block.start; index < block.end; index += 1) {
			firstOpenState.index = index;
			visitInstructionOpenUpvalueRegisters(
				instructions[index],
				maxRegister,
				resolveClosureUpvalues,
				firstOpenState,
				recordFirstOpen,
			);
		}

		const live = liveOut[blockIndex].slice();
		backward.live = live;
		for (let index = block.end - 1; index >= block.start; index -= 1) {
			const instruction = instructions[index];
			backward.index = index;
			backward.hasDefs = false;
			backward.observed = false;
			backward.killDefs = instruction.op !== OpCode.ITERN;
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
				resolveClosureUpvalues,
				live,
				markLiveUse,
			);
		}
	}

	return removed === 0
		? set
		: remapInstructions(instructions, ranges, keep, true);
};
