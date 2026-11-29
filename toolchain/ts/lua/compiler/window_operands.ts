import { TableOperation, CallOperation } from './ir_opcode';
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
	tableBases: ReadonlyMap<number, number>;
};

/** Firmware borrows only the dead suffix. In particular the values to
 * return, and the physical lanes behind open cells, remain in place. */
export function windowOperandFrontiers(instructions: readonly Instruction[], maxStack: number,
	resolveClosure: ClosureUpvalueResolver, stores: boolean, closes: boolean, reads: boolean, captures: boolean): WindowOperandPlan {
	const rows = instructions.slice();
	const blocks = buildBasicBlocks(rows);
	const { predecessors, successors } = buildBlockGraph(rows, blocks);
	const maxRegister = maxStack - 1;
	const liveOut = computeBlockLiveOut(rows, blocks, successors, maxRegister, resolveClosure);
	const openIn = computeBlockOpenUpvaluesIn(rows, blocks, predecessors, maxRegister, resolveClosure);
	const frontiers = new Map<number, number>();
	const tableBases = new Map<number, number>();
	for (let blockIndex = 0; blockIndex < blocks.length; ++blockIndex) {
		const { start, end } = blocks[blockIndex];
		const open = openIn[blockIndex];
		for (let index = start; index < end; ++index) {
			const row = rows[index];
			visitInstructionOpenUpvalueRegisters(row, maxRegister, resolveClosure, open, mark);
			if (reads && (row.op === TableOperation.Get || row.op === TableOperation.GetInteger || row.op === TableOperation.GetField)
				|| stores && (row.op === TableOperation.Set || row.op === TableOperation.SetField || row.op === TableOperation.SetInteger)
				|| captures && (row.op === CallOperation.ReadCapture || row.op === CallOperation.WriteCapture)) {
				frontiers.set(index, open.lastIndexOf(1) + 1);
			} else if (closes && ((row.op === OpCode.JMP && row.a !== 0) || row.op === OpCode.RFE || row.op === CallOperation.Return)) {
				const lastOpen = open.lastIndexOf(1);
				if (lastOpen >= (row.op === OpCode.JMP ? row.a - 1 : 0)) frontiers.set(index, lastOpen + 1);
			}
		}
		const live = liveOut[blockIndex];
		for (let index = end - 1; index >= start; --index) {
			const row = rows[index];
			visitInstructionDefs(row, maxRegister, live, clear);
			const openEnd = frontiers.get(index);
			if (openEnd !== undefined) {
				const floor = Math.max(openEnd, live.lastIndexOf(1) + 1);
				if (stores && (row.op === TableOperation.Set || row.op === TableOperation.SetField || row.op === TableOperation.SetInteger)) {
					const receiver = row.a, key = row.op === TableOperation.Set ? row.b : -1, value = row.c;
					let bestBase = -1, bestPlaced = 0;
					for (let lane = 1; lane <= 3; ++lane) {
						const base = (lane === 1 ? receiver : lane === 2 ? key : value) - lane;
						if (base < floor) continue;
						const receiverPlaced = receiver === base + 1, keyPlaced = key === base + 2, valuePlaced = value === base + 3;
						// The emitter writes receiver, key, then value. No
						// write may overwrite a source that has not been read.
						if (!receiverPlaced && (key === base + 1 || value === base + 1)
							|| !keyPlaced && value === base + 2) continue;
						const placed = +receiverPlaced + +keyPlaced + +valuePlaced;
						if (placed > bestPlaced || placed === bestPlaced && base < bestBase) {
							bestBase = base;
							bestPlaced = placed;
						}
					}
					if (bestBase >= 0) tableBases.set(index, bestBase);
				} else if (reads && (row.op === TableOperation.Get || row.op === TableOperation.GetField || row.op === TableOperation.GetInteger)) {
					const base = row.a;
					const key = row.op === TableOperation.Get ? row.c : -1;
					// The result may overwrite its old lane, but the key
					// must survive receiver setup until the transfer.
					if (base >= floor && (row.b === base + 1 || key === base + 2)
						&& (row.b === base + 1 || key !== base + 1)) tableBases.set(index, base);
				}
			}
			visitInstructionUses(row, maxRegister, resolveClosure, live, mark);
			if (openEnd !== undefined) frontiers.set(index, Math.max(openEnd, live.lastIndexOf(1) + 1));
		}
	}
	return { frontiers, tableBases };
}
