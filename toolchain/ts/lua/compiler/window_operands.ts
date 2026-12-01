import { CallOperation } from './ir_opcode';
import { buildBasicBlocks, buildBlockGraph } from './control_flow';
import type { Instruction } from './optimizer';
import {
	computeBlockLiveOut, visitInstructionDefs, visitInstructionUses, type ClosureCaptureResolver,
} from './optimizer/liveness';

function mark(lanes: Uint8Array, register: number): void { lanes[register] = 1; }
function clear(lanes: Uint8Array, register: number): void { lanes[register] = 0; }

export type WindowOperandPlan = { frontiers: ReadonlyMap<number, number> };

/** Firmware borrows the dead suffix of the caller. Typed Cells own their
 * storage independently; no lexical binding can pin a source register. */
export function windowOperandFrontiers(instructions: readonly Instruction[], maxStack: number,
	resolveClosure: ClosureCaptureResolver): WindowOperandPlan {
	const rows = instructions.slice();
	const blocks = buildBasicBlocks(rows);
	const graph = buildBlockGraph(rows, blocks);
	const maxRegister = maxStack - 1;
	const liveOut = computeBlockLiveOut(rows, blocks, graph, maxRegister, resolveClosure);
	const frontiers = new Map<number, number>();
	for (let blockIndex = 0; blockIndex < blocks.length; ++blockIndex) {
		const { start, end } = blocks[blockIndex], live = liveOut[blockIndex];
		for (let index = end - 1; index >= start; --index) {
			const row = rows[index];
			visitInstructionDefs(row, maxRegister, live, clear);
			if (row.op === CallOperation.Call) frontiers.set(index, live.lastIndexOf(1) + 1);
			visitInstructionUses(row, maxRegister, resolveClosure, live, mark);
		}
	}
	return { frontiers };
}
