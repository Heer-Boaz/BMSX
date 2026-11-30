import { CallOperation } from './ir_opcode';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { buildBasicBlocks, buildBlockGraph } from './control_flow';
import type { Instruction } from './optimizer';
import {
	computeBlockLiveOut, computeBlockOpenUpvaluesIn, visitInstructionDefs, visitInstructionOpenUpvalueRegisters,
	visitInstructionUses, type ClosureUpvalueResolver,
} from './optimizer/liveness';

function mark(lanes: Uint8Array, register: number): void { lanes[register] = 1; }
function clear(lanes: Uint8Array, register: number): void { lanes[register] = 0; }

export type WindowOperandPlan = {
	frontiers: ReadonlyMap<number, number>;
};

/** Firmware borrows only the dead suffix. In particular the values to
 * return, and the physical lanes behind open cells, remain in place. */
export function windowOperandFrontiers(instructions: readonly Instruction[], maxStack: number,
	resolveClosure: ClosureUpvalueResolver, closes: boolean, captures: boolean): WindowOperandPlan {
	const rows = instructions.slice();
	const blocks = buildBasicBlocks(rows);
	const { predecessors, successors } = buildBlockGraph(rows, blocks);
	const maxRegister = maxStack - 1;
	const liveOut = computeBlockLiveOut(rows, blocks, successors, maxRegister, resolveClosure);
	const openIn = computeBlockOpenUpvaluesIn(rows, blocks, predecessors, maxRegister, resolveClosure);
	const frontiers = new Map<number, number>();
	for (let blockIndex = 0; blockIndex < blocks.length; ++blockIndex) {
		const { start, end } = blocks[blockIndex];
		const open = openIn[blockIndex];
		for (let index = start; index < end; ++index) {
			const row = rows[index];
			visitInstructionOpenUpvalueRegisters(row, maxRegister, resolveClosure, open, mark);
			if (row.op === CallOperation.Call) {
				// CALL kills its logical suffix, except for homes still named
				// by open cells. The outgoing window may reuse everything else.
				frontiers.set(index, open.lastIndexOf(1) + 1);
			} else if (captures && (row.op === CallOperation.ReadCapture || row.op === CallOperation.WriteCapture)) {
				frontiers.set(index, open.lastIndexOf(1) + 1);
			} else if (closes && ((row.op === OpCode.JMP && row.a !== 0) || row.op === CallOperation.Return)) {
				const lastOpen = open.lastIndexOf(1);
				if (lastOpen >= (row.op === OpCode.JMP ? row.a - 1 : 0)) frontiers.set(index, lastOpen + 1);
			}
		}
		const live = liveOut[blockIndex];
		for (let index = end - 1; index >= start; --index) {
			const row = rows[index];
			visitInstructionDefs(row, maxRegister, live, clear);
			const openEnd = frontiers.get(index);
			if (openEnd !== undefined && row.op === CallOperation.Call)
				frontiers.set(index, Math.max(openEnd, live.lastIndexOf(1) + 1));
			visitInstructionUses(row, maxRegister, resolveClosure, live, mark);
			if (openEnd !== undefined && row.op !== CallOperation.Call) frontiers.set(index, Math.max(openEnd, live.lastIndexOf(1) + 1));
		}
	}
	return { frontiers };
}
