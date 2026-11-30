import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
import { WordCallRegister } from '../call_abi';
import { PROGRAM_STACK_ROOT_TAG_SHIFT, type ProgramStackMap } from '../program';
import { wordValueTag } from '../word_values';
import { BLUA32_STACK_MAP_PAIR_BIT } from '../../../../../machine/ts/spec/blua32/image_format';
import { buildBasicBlocks, buildBlockGraph } from '../control_flow';
import { NumericOperation, CallOperation, ReturnSource, TableOperation } from '../ir_opcode';
import type { Instruction } from './index';
import {
	computeBlockOpenUpvaluesIn, computeInstructionLivenessAt, visitInstructionDefs,
	visitInstructionOpenUpvalueRegisters, type ClosureUpvalueResolver,
} from './liveness';
import { SsaValueType, WordValueWidth } from './value_types';
import type { WordFrame } from './word_frame';

const heapReferences = SsaValueType.String | SsaValueType.Table | SsaValueType.Closure | SsaValueType.Thread;

function open(slots: Uint8Array, slot: number): void { slots[slot] = 1; }
function kill(slots: Uint8Array, slot: number): void { slots[slot] = 0; }

export type CallRootMap = Omit<ProgramStackMap, 'pcOffset'>;

const incomingTuple = [{ first: WordCallRegister.First, count: WordCallRegister.Count }] as const;

function readsIncomingTuple(row: Instruction): boolean {
	return row.op === CallOperation.Varargs && row.b !== 1
		|| row.op === CallOperation.Return && row.c === ReturnSource.ExtraArguments
		|| borrowsIncomingTuple(row);
}

function borrowsIncomingTuple(row: Instruction): boolean {
	return row.op === OpCode.SVC && row.resumableSupervisorCall === true && !row.inlineSupervisorWindow;
}

function mayCallFirmware(row: Instruction): boolean {
	switch (row.op) {
		case OpCode.SVC: return row.resumableSupervisorCall === true;
		case NumericOperation.FloorDivide: case NumericOperation.Modulus: case NumericOperation.Divide: case NumericOperation.BitwiseNot: case NumericOperation.Negate: case OpCode.ADD: case OpCode.SUB: case OpCode.MUL:
		case OpCode.FLOORDIV: case OpCode.MOD:
		case NumericOperation.Equal: case NumericOperation.Less: case NumericOperation.LessEqual:
		case CallOperation.Call: case CallOperation.ReadCapture: case CallOperation.WriteCapture:
		case TableOperation.Get: case TableOperation.GetField: case TableOperation.GetInteger:
		case TableOperation.Set: case TableOperation.SetField: case TableOperation.SetInteger:
			return true;
		default: return false;
	}
}

/** Retained caller homes at calls and resumable supervisor boundaries.
 * Lowering supplies the final continuation PC and outgoing arguments from
 * the actual ABI placement. The current callable belongs to this frame. */
export function planCallRootMaps(
	rows: readonly Instruction[], frame: WordFrame, resolveClosure: ClosureUpvalueResolver,
): ReadonlyMap<number, CallRootMap> {
	const points: number[] = [];
	for (let i = 0; i < rows.length; ++i)
		if (mayCallFirmware(rows[i])) points.push(i);
	const maps = new Map<number, CallRootMap>();
	if (points.length === 0) return maps;
	const maxRegister = frame.widths.length - 1;
	const liveOut = computeInstructionLivenessAt(rows, maxRegister, points, resolveClosure, 'out');
	const blocks = buildBasicBlocks(rows);
	const { predecessors, successors } = buildBlockGraph(rows, blocks);
	// A frame-observing SVC consumes its tuple while the thread is
	// stopped; earlier safepoints retain it if they can reach that use.
	const lastTupleUse = new Uint32Array(blocks.length);
	const tupleNeededIn = new Uint8Array(blocks.length);
	const pending: number[] = [];
	for (let b = 0; b < blocks.length; ++b) {
		const { start, end } = blocks[b];
		for (let i = end - 1; i >= start; --i) {
			if (!readsIncomingTuple(rows[i])) continue;
			lastTupleUse[b] = i + 1;
			tupleNeededIn[b] = 1;
			pending.push(b);
			break;
		}
	}
	while (pending.length !== 0) {
		for (const predecessor of predecessors[pending.pop()!]) {
			if (tupleNeededIn[predecessor]) continue;
			tupleNeededIn[predecessor] = 1;
			pending.push(predecessor);
		}
	}
	const openIn = computeBlockOpenUpvaluesIn(rows, blocks, predecessors, maxRegister, resolveClosure);
	let point = 0;
	for (let blockIndex = 0; blockIndex < blocks.length; ++blockIndex) {
		const { start, end } = blocks[blockIndex], captured = openIn[blockIndex];
		const tupleNeededOut = successors[blockIndex].some(next => tupleNeededIn[next] !== 0);
		for (let i = start; i < end; ++i) {
			const row = rows[i];
			visitInstructionOpenUpvalueRegisters(row, maxRegister, resolveClosure, captured, open);
			if (i !== points[point]) continue;
			const live = liveOut[point++];
			// Results do not exist yet while the caller is suspended, but
			// an open cell can still refer to its old contents.
			visitInstructionDefs(row, maxRegister, live, kill);
			const roots: number[] = [WordCallRegister.Callable | BLUA32_STACK_MAP_PAIR_BIT];
			for (let slot = 0; slot <= maxRegister; ++slot) {
				if (!(live[slot] || captured[slot]) || !(frame.homeTypes[slot] & heapReferences)) continue;
				const pair = frame.widths[slot] === WordValueWidth.Pair ? BLUA32_STACK_MAP_PAIR_BIT : 0;
				const tag = pair ? 0 : wordValueTag(frame.homeTypes[slot]) << PROGRAM_STACK_ROOT_TAG_SHIFT;
				roots.push(frame.bases[slot] | pair | tag);
			}
			maps.set(i, tupleNeededOut || lastTupleUse[blockIndex] > i + 1 || borrowsIncomingTuple(row) ? { roots, tuples: incomingTuple } : { roots });
		}
	}
	return maps;
}
