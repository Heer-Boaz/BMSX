import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
import { ValueMoveKind } from '../../../../../machine/ts/spec/blua32/instruction_format';
import { BLUA32_STACK_MAP_PAIR_BIT } from '../../../../../machine/ts/spec/blua32/image_format';
import { CallOperation, TableOperation } from '../ir_opcode';
import type { Instruction } from './index';
import { visitInstructionOpenUpvalueRegisters, visitInstructionUses, type ClosureUpvalueResolver } from './liveness';
import { replacesSupervisorContext, SsaValueType, wordValueWidth, WordValueWidth, type inferSsaValueTypes } from './value_types';
import type { WordFrame } from './word_frame';
import { planCallRootMaps } from './word_roots';

/** Which scalar definitions must publish their software tag? Payload and
 * tag demand are distinct: a raw word consumer does not observe a tag, but
 * a dynamic tuple, open cell or pair root does. SSA edges carry that demand
 * through copies and phi nodes, including loop-carried values. */
export function planWordTagWrites(
	rows: readonly Instruction[], frame: WordFrame, analysis: ReturnType<typeof inferSsaValueTypes>,
	resolveClosure: ClosureUpvalueResolver,
): Uint8Array {
	const writes = new Uint8Array(rows.length).fill(1);
	const graph = analysis.ssa;
	if (!graph || graph.predecessors[0]?.length || rows.some(row => row.unknownFunctionBinding
		|| replacesSupervisorContext(row) || row.op === OpCode.JAL || row.op === OpCode.JREG
		|| row.op === OpCode.MOV && (row.c === ValueMoveKind.SetBase || row.c === ValueMoveKind.AddBase
			|| row.c === ValueMoveKind.ReadIndexed || row.c === ValueMoveKind.WriteIndexed))) return writes;
	const { valueDef, valueReg, phiByBlock } = graph;
	const needed = new Uint8Array(valueDef.length), pending: number[] = [];
	const need = (id: number): void => {
		if (id < 0 || needed[id]) return;
		needed[id] = 1;
		pending.push(id);
	};
	const count = frame.widths.length, current = new Int32Array(count);
	const captured = new Uint8Array(count);
	const pin = (slots: Uint8Array, slot: number): void => { slots[slot] = 1; };
	const points: number[] = [];
	for (let i = 0; i < rows.length; ++i) {
		const row = rows[i];
		visitInstructionOpenUpvalueRegisters(row, count - 1, resolveClosure, captured, pin);
		if (row.op === CallOperation.Call || row.op === CallOperation.ReadCapture || row.op === CallOperation.WriteCapture
			|| row.op === CallOperation.Return || row.op === OpCode.SVC || row.op === OpCode.JMP && row.a !== 0) points.push(i);
	}
	// Use the same root contract as continuation emission. A statically
	// classified reference needs its payload; only a pair root reads a tag.
	const roots = planCallRootMaps(rows, frame, analysis, resolveClosure, points, null, false);
	const rootSlots = new Int32Array(frame.wordCount).fill(-1);
	for (let r = 0; r < count; ++r)
		if (frame.widths[r] === WordValueWidth.Pair) rootSlots[frame.bases[r]] = r;
	const readsTag = (slot: number, type: SsaValueType): boolean => frame.widths[slot] === WordValueWidth.Pair
		&& (type === SsaValueType.Boolean || wordValueWidth(type) === WordValueWidth.Pair);
	const needHomeTag = (_: undefined, slot: number): void => {
		if (readsTag(slot, frame.homeTypes[slot])) need(current[slot]);
	};
	for (let b = 0; b < analysis.blocks.length; ++b) {
		const entry = analysis.entryValuesByBlock[b];
		if (!entry) continue;
		current.fill(-1);
		current.set(entry);
		const { start, end } = analysis.blocks[b];
		for (let i = start; i < end; ++i) {
			const row = rows[i];
			for (const root of roots.get(i)?.roots ?? []) {
				if (!(root & BLUA32_STACK_MAP_PAIR_BIT)) continue;
				const slot = rootSlots[root & (BLUA32_STACK_MAP_PAIR_BIT - 1)];
				if (slot >= 0) need(current[slot]);
			}
			if (row.op === OpCode.MOV) {
				const type = analysis.operand(i, 'b');
				// Writable cells have no SSA definition. Their copy still
				// publishes a complete pair, so it is a tag-demand sink even
				// when an inlined binder no longer names the captured home.
				const copyReadsTag = row.c === ValueMoveKind.Copy && (
					frame.widths[row.a] === WordValueWidth.Single && type === SsaValueType.Boolean
					|| frame.widths[row.a] === WordValueWidth.Pair && !analysis.instrDefs[i].some(def => def.reg === row.a));
				if ((row.c === ValueMoveKind.Tag || copyReadsTag) && readsTag(row.b, type)) need(current[row.b]);
			} else if (row.op === CallOperation.Call || row.op === CallOperation.Return || row.op === CallOperation.WriteCapture
				|| row.op >= TableOperation.Get && row.op <= TableOperation.SetField) {
				visitInstructionUses(row, count - 1, resolveClosure, undefined, needHomeTag);
			}
			for (const def of analysis.instrDefs[i]) {
				current[def.reg] = def.valueId;
				if (captured[def.reg]) need(def.valueId);
			}
		}
	}
	while (pending.length !== 0) {
		const id = pending.pop()!, def = valueDef[id];
		if (def.kind === 'phi') {
			for (const input of phiByBlock[def.index].get(valueReg[id])!.args) need(input);
		} else if (def.index >= 0) {
			const row = rows[def.index];
			if (row.op !== OpCode.MOV || row.c !== ValueMoveKind.Copy
				|| !readsTag(row.b, analysis.operand(def.index, 'b'))) continue;
			const source = analysis.instrUses[def.index].find(use => use.field === 'b');
			if (source) need(source.valueId);
		}
	}
	for (let i = 0; i < rows.length; ++i) {
		const register = rows[i].a;
		if (frame.widths[register] !== WordValueWidth.Pair) continue;
		const def = analysis.instrDefs[i].find(value => value.reg === register);
		if (def && !needed[def.valueId]) writes[i] = 0;
	}
	return writes;
}
