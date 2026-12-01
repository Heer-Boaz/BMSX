import { blua32DebugValueLocationsEqual as debugValueLocationsEqual, Blua32DebugValueKind as Kind, type Blua32DebugValueLocation, type Blua32DebugValueRange } from '../../../../../machine/ts/spec/blua32/debug_value';
import { ValueTag } from '../../../../../machine/ts/spec/blua32/value_tag';
import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
import type { LocalSlotDebug, OuterBindingDebug } from '../program';
import { wordValueTag } from '../word_values';
import type { Instruction } from './index';
import type { FrameSlotAllocation } from './frame_slots';
import type { WordLanes } from './word_frame';
import { SsaValueType, nullableWordReference, wordValueWidth, WordValueWidth, type inferSsaValueTypes } from './value_types';
import { visitDominatorTree } from './ssa';
import { Blua32TypeRefKind } from '../../../../../machine/ts/spec/blua32/type_format';

export { blua32DebugValueLocationsEqual as debugValueLocationsEqual } from '../../../../../machine/ts/spec/blua32/debug_value';

/** Ranges initially use logical instruction indices; final encoding maps them to PCs. */
export type DebugWordValues = ReadonlyMap<number, readonly Blua32DebugValueRange[]>;

type DebugRange = { start: number; end: number; location: Blua32DebugValueLocation };
type SelectedWord = {
	logical: number;
	registerIndex: number;
	width: WordValueWidth;
	homeType: SsaValueType;
	value: number;
	type: SsaValueType | undefined;
	typedLocation: Blua32DebugValueLocation | undefined;
	pairLocation: Blua32DebugValueLocation | undefined;
	location: Blua32DebugValueLocation | undefined;
	unsigned: boolean;
	range: DebugRange | undefined;
	ranges: DebugRange[] | undefined;
};

const nilLocation: Blua32DebugValueLocation = { kind: Kind.Constant, tag: ValueTag.Nil, word: 0 };
const trueLocation: Blua32DebugValueLocation = { kind: Kind.Constant, tag: ValueTag.True, word: 0 };
const falseLocation: Blua32DebugValueLocation = { kind: Kind.Constant, tag: ValueTag.False, word: 0 };

/** Observe existing SSA evidence, never keep tags alive only for a debugger. */
export function planDebugWordValues(rows: readonly Instruction[], analysis: ReturnType<typeof inferSsaValueTypes>, frame: WordLanes,
	tagWrites: Uint8Array | undefined, locals: readonly LocalSlotDebug[], outers: readonly OuterBindingDebug[], allocation?: FrameSlotAllocation): DebugWordValues {
	const selected: SelectedWord[] = [];
	const byLogical: (SelectedWord | undefined)[] = new Array(frame.bases.length);
	const select = (reg: number, unsigned = false): void => {
		const logical = allocation && reg < allocation.slots.length ? allocation.slots[reg] : reg;
		if (!(logical >= 0 && logical < frame.bases.length)) return;
		const previous = byLogical[logical];
		if (previous !== undefined) { previous.unsigned &&= unsigned; return; }
		const word: SelectedWord = { logical, registerIndex: frame.bases[logical], width: frame.widths[logical], homeType: frame.homeTypes[logical], value: -1,
			type: undefined, typedLocation: undefined, pairLocation: undefined, location: undefined, unsigned, range: undefined, ranges: undefined };
		selected.push(word);
		byLogical[logical] = word;
	};
	for (const local of locals) select(local.registerIndex, local.scalarType === Blua32TypeRefKind.U32);
	for (const outer of outers) if (outer.location?.inStack) select(outer.location.index);
	const result = new Map<number, DebugRange[]>();
	const graph = analysis.ssa;
	if (selected.length === 0 || graph === undefined) return result;
	// A pair may have a deliberately omitted tag. Phi inputs carry the same
	// availability obligation; a known scalar still needs only its payload.
	let tags: Uint8Array | undefined;
	if (tagWrites !== undefined && selected.some(word => word.width === WordValueWidth.Pair)) {
		tags = new Uint8Array(graph.valueDef.length).fill(1);
		for (let id = 0; id < tags.length; ++id) {
			const def = graph.valueDef[id];
			if (def.kind === 'instr' && def.index >= 0 && tagWrites[def.index] === 0) tags[id] = 0;
		}
		let changed = true;
		while (changed) {
			changed = false;
			for (let id = 0; id < tags.length; ++id) {
				const def = graph.valueDef[id];
				if (tags[id] !== 0 && def.kind === 'phi'
					&& graph.phiByBlock[def.index].get(graph.valueReg[id])!.args.some(input => input >= 0 && tags![input] === 0)) {
					tags[id] = 0; changed = true;
				}
			}
		}
	}
	const observe = (word: SelectedWord, index: number, end: number, enteringBlock: boolean): void => {
		const { logical, width, registerIndex } = word;
		const id = word.value, type = word.unsigned ? SsaValueType.Unsigned : id < 0 ? word.homeType : analysis.useType(index, id);
		if (word.type !== type) {
			word.type = type;
			if (type === SsaValueType.Nil) word.typedLocation = nilLocation;
			else if (width !== WordValueWidth.NoWord && type === SsaValueType.Unsigned) word.typedLocation = { kind: Kind.Unsigned, registerIndex };
			else if (width === WordValueWidth.Single && type === SsaValueType.Boolean) word.typedLocation = { kind: Kind.Boolean, registerIndex };
			else if (width !== WordValueWidth.NoWord && type !== SsaValueType.Boolean && wordValueWidth(type) === WordValueWidth.Single)
				word.typedLocation = { kind: Kind.Scalar, registerIndex, tag: wordValueTag(type), zeroIsNil: nullableWordReference(type) };
			else word.typedLocation = undefined;
		}
		let location = word.typedLocation;
		if (location === undefined && width === WordValueWidth.Pair) {
			const def = id < 0 ? undefined : graph.valueDef[id];
			const op = def?.kind === 'instr' && def.index >= 0 ? rows[def.index].op : undefined;
			if (type === SsaValueType.Boolean && (op === OpCode.KTRUE || op === OpCode.KFALSE))
				location = op === OpCode.KTRUE ? trueLocation : falseLocation;
			else if (id < 0 || tags === undefined || tags[id] !== 0)
				location = word.pairLocation ??= { kind: Kind.Pair, registerIndex, tagRegisterIndex: registerIndex + 1 };
		}
		if (!enteringBlock) {
			if (word.location === location || word.location !== undefined && location !== undefined && debugValueLocationsEqual(word.location, location)) return;
			if (word.range !== undefined) word.range.end = index;
		}
		word.location = location;
		word.range = undefined;
		if (location === undefined) return;
		let ranges = word.ranges;
		if (ranges === undefined) { ranges = word.ranges = []; result.set(logical, ranges); }
		const previous = ranges[ranges.length - 1];
		if (previous !== undefined && previous.end === index && debugValueLocationsEqual(previous.location, location)) {
			previous.end = end;
			word.range = previous;
		} else {
			const range = { start: index, end, location };
			ranges.push(range);
			word.range = range;
		}
	};
	// Only source-visible homes need reaching values. Reuse the existing SSA
	// graph, but do not copy, log or undo definitions of compiler temporaries.
	// A definition becomes visible immediately before the next instruction;
	// refinements and phis are observed on entry to each dominator block.
	const undoWords: SelectedWord[] = [], undoValues: number[] = [], checkpoints: number[] = [];
	const pending = new Uint8Array(frame.bases.length), changed: SelectedWord[] = [];
	for (const word of selected) word.value = graph.initialValues[word.logical];
	const write = (word: SelectedWord, value: number): void => {
		undoWords.push(word); undoValues.push(word.value); word.value = value;
	};
	visitDominatorTree(graph.domChildren, block => {
		checkpoints.push(undoWords.length);
		for (const phi of graph.phiByBlock[block].values()) {
			const word = byLogical[phi.reg];
			if (word !== undefined) write(word, phi.dest);
		}
		const { start, end } = graph.blocks[block];
		for (const word of selected) observe(word, start, end, true);
		for (let index = start; index < end; ++index) {
			for (const def of graph.instrDefs[index]) {
				const word = byLogical[def.reg];
				if (word === undefined || word.value === def.valueId) continue;
				write(word, def.valueId);
				if (pending[def.reg] !== 0) continue;
				pending[def.reg] = 1; changed.push(word);
			}
			for (const word of changed) {
				pending[word.logical] = 0;
				if (index + 1 < end) observe(word, index + 1, end, false);
			}
			changed.length = 0;
		}
	}, () => {
		const checkpoint = checkpoints.pop()!;
		while (undoWords.length > checkpoint) undoWords.pop()!.value = undoValues.pop()!;
	});
	// Dominator traversal is not necessarily instruction order. Keep the public
	// PC map sorted and coalesce only equal adjacent materializations.
	for (const ranges of result.values()) {
		ranges.sort((a, b) => a.start - b.start);
		let length = 0;
		for (const range of ranges) {
			const previous = ranges[length - 1];
			if (previous !== undefined && previous.end === range.start && debugValueLocationsEqual(previous.location, range.location))
				previous.end = range.end;
			else ranges[length++] = range;
		}
		ranges.length = length;
	}
	return result;
}
