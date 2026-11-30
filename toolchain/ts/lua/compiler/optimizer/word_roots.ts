import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
import { WordCallRegister } from '../call_abi';
import { PROGRAM_STACK_ROOT_TAG_SHIFT, type ProgramStackMap } from '../program';
import { wordValueTag } from '../word_values';
import { BLUA32_STACK_MAP_PAIR_BIT } from '../../../../../machine/ts/spec/blua32/image_format';
import { buildBasicBlocks, buildBlockGraph } from '../control_flow';
import { CallOperation, ReturnSource } from '../ir_opcode';
import type { Instruction } from './index';
import {
	computeInstructionLivenessAt, visitInstructionDefs,
	visitInstructionOpenUpvalueRegisters, visitInstructionUses, type ClosureUpvalueResolver,
} from './liveness';
import { SsaValueType, WordValueWidth, wordValueWidth, type inferSsaValueTypes } from './value_types';
import type { WordFrame } from './word_frame';

const heapReferences = SsaValueType.String | SsaValueType.Table | SsaValueType.Closure | SsaValueType.Thread;

function open(slots: Uint8Array, slot: number): void { slots[slot] = 1; }
function kill(slots: Uint8Array, slot: number): void { slots[slot] = 0; }

export type CallRootMap = Omit<ProgramStackMap, 'pcOffset'>;

const incomingTuple = [{ first: WordCallRegister.ExtraLane, count: WordCallRegister.ExtraCount }] as const;

const returningTuple = [{ first: WordCallRegister.Destination, count: WordCallRegister.Remaining }] as const;

export function readsIncomingTuple(row: Instruction): boolean {
	return row.op === CallOperation.Varargs && row.b !== 1
		|| row.op === CallOperation.Return && row.c === ReturnSource.ExtraArguments
		|| borrowsIncomingTuple(row);
}

function borrowsIncomingTuple(row: Instruction): boolean {
	return row.op === OpCode.SVC && row.resumableSupervisorCall === true && !row.inlineSupervisorWindow;
}

/** Shared by child-window placement and root publication: a caller can
 * overwrite the incoming tail only when no successor can observe it. */
export function incomingTupleLifetime(rows: readonly Instruction[]): Uint8Array | null {
	if (!rows.some(readsIncomingTuple)) return null;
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
	const retained = new Uint8Array(rows.length);
	for (let b = 0; b < blocks.length; ++b) {
		const { start, end } = blocks[b];
		const last = lastTupleUse[b] - 1;
		if (successors[b].some(next => tupleNeededIn[next] !== 0)) retained.fill(1, start, end);
		else if (last >= start) {
			const row = rows[last];
			const stopped = borrowsIncomingTuple(row) || row.op === CallOperation.Return;
			retained.fill(1, start, last + +stopped);
		}
	}
	return retained;
}

/** Retained caller homes at calls and resumable supervisor boundaries.
 * Lowering supplies the final continuation PC and outgoing arguments from
 * the actual ABI placement. The current callable belongs to this frame. */
export function planCallRootMaps(
	rows: readonly Instruction[], frame: WordFrame, analysis: ReturnType<typeof inferSsaValueTypes>, resolveClosure: ClosureUpvalueResolver, points: number[],
	tupleLive = incomingTupleLifetime(rows), hasCallable = true,
): ReadonlyMap<number, CallRootMap> {
	const maps = new Map<number, CallRootMap>();
	if (points.length === 0) return maps;
	const maxRegister = frame.widths.length - 1;
	const liveOut = computeInstructionLivenessAt(rows, maxRegister, points, resolveClosure, 'out');
	const reaching = new Int32Array(frame.widths.length);
	let block = -1, cursor = 0;
	for (let point = 0; point < points.length; ++point) {
		const i = points[point], row = rows[i], live = liveOut[point];
		const b = analysis.ssa!.blockForIndex[i];
		if (block !== b) {
			block = b;
			reaching.fill(-1);
			reaching.set(analysis.entryValuesByBlock[b]);
			cursor = analysis.blocks[b].start;
		}
		while (cursor < i) {
			for (const def of analysis.instrDefs[cursor++]) reaching[def.reg] = def.valueId;
		}
		// Results do not exist yet. During closure construction the cell
		// may not yet be linked, so its source is a frame root here.
		// Once linked the stopped thread traces the actual open-cell
		// list, not the union of captures on all predecessor paths.
		visitInstructionDefs(row, maxRegister, live, kill);
		visitInstructionOpenUpvalueRegisters(row, maxRegister, resolveClosure, live, open);
		// The raw capture writer may suspend before publishing its pair
		// to the cell. Its source remains an owner until that store.
		if (row.op === CallOperation.WriteCapture) live[row.a] = 1;
		const closing = row.op === CallOperation.Return;
		const openResults = closing && row.c === ReturnSource.Registers && row.b === 0;
		if (closing && !openResults)
			visitInstructionUses(row, maxRegister, resolveClosure, live, open);
		const roots: number[] = hasCallable ? [WordCallRegister.Callable | BLUA32_STACK_MAP_PAIR_BIT] : [];
		for (let slot = 0; slot <= maxRegister; ++slot) {
			if (!live[slot] || !(frame.homeTypes[slot] & heapReferences)) continue;
			// A single physical home can hold an Integer at this call and
			// a reference later. Classify the value at the stopped PC, not
			// the union of all definitions ever assigned to the home.
			const id = reaching[slot];
			const known = id < 0 ? frame.homeTypes[slot] : (analysis.useType(i, id) || SsaValueType.Any) & frame.homeTypes[slot];
			if (!(known & heapReferences)) continue;
			const pair = wordValueWidth(known) === WordValueWidth.Pair ? BLUA32_STACK_MAP_PAIR_BIT : 0;
			const tag = pair ? 0 : wordValueTag(known) << PROGRAM_STACK_ROOT_TAG_SHIFT;
			roots.push(frame.bases[slot] | pair | tag);
		}
		if (openResults) maps.set(i, { roots, tuples: returningTuple });
		else if (tupleLive?.[i]) maps.set(i, { roots, tuples: incomingTuple });
		else maps.set(i, { roots });
	}
	return maps;
}
