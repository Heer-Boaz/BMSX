import { blua32DebugValueLocationsEqual as debugValueLocationsEqual, Blua32DebugValueKind as Kind, type Blua32DebugValueLocation, type Blua32DebugValueRange } from '../../../../../machine/ts/spec/blua32/debug_value';
import { ValueTag } from '../../../../../machine/ts/spec/blua32/value_tag';
import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
import type { LocalSlotDebug, OuterBindingDebug } from '../program';
import { wordValueTag } from '../word_values';
import type { Instruction } from './index';
import type { FrameSlotAllocation } from './frame_slots';
import type { WordFrame } from './word_frame';
import { SsaValueType, nullableWordReference, wordValueWidth, WordValueWidth, type inferSsaValueTypes } from './value_types';
import { visitSsaReachingValues } from './ssa';

export { blua32DebugValueLocationsEqual as debugValueLocationsEqual } from '../../../../../machine/ts/spec/blua32/debug_value';

/** Ranges initially use logical instruction indices; final encoding maps them to PCs. */
export type DebugWordValues = ReadonlyMap<number, readonly Blua32DebugValueRange[]>;

type DebugRange = { start: number; end: number; location: Blua32DebugValueLocation };
type SelectedWord = {
	logical: number;
	registerIndex: number;
	width: WordValueWidth;
	homeType: SsaValueType;
	type: SsaValueType | undefined;
	typedLocation: Blua32DebugValueLocation | undefined;
	pairLocation: Blua32DebugValueLocation | undefined;
	location: Blua32DebugValueLocation | undefined;
	range: DebugRange | undefined;
	ranges: DebugRange[] | undefined;
};

const nilLocation: Blua32DebugValueLocation = { kind: Kind.Constant, tag: ValueTag.Nil, word: 0 };
const trueLocation: Blua32DebugValueLocation = { kind: Kind.Constant, tag: ValueTag.True, word: 0 };
const falseLocation: Blua32DebugValueLocation = { kind: Kind.Constant, tag: ValueTag.False, word: 0 };

/** Observe existing SSA evidence, never keep tags alive only for a debugger. */
export function planDebugWordValues(rows: readonly Instruction[], analysis: ReturnType<typeof inferSsaValueTypes>, frame: WordFrame,
	tagWrites: Uint8Array | undefined, locals: readonly LocalSlotDebug[], outers: readonly OuterBindingDebug[], allocation?: FrameSlotAllocation): DebugWordValues {
	const selected: SelectedWord[] = [];
	const byLogical: (SelectedWord | undefined)[] = new Array(frame.bases.length);
	const select = (reg: number): void => {
		const logical = allocation && reg < allocation.slots.length ? allocation.slots[reg] : reg;
		if (!(logical >= 0 && logical < frame.bases.length) || byLogical[logical] !== undefined) return;
		const word: SelectedWord = { logical, registerIndex: frame.bases[logical], width: frame.widths[logical], homeType: frame.homeTypes[logical],
			type: undefined, typedLocation: undefined, pairLocation: undefined, location: undefined, range: undefined, ranges: undefined };
		selected.push(word);
		byLogical[logical] = word;
	};
	for (const local of locals) select(local.registerIndex);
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
	const observe = (word: SelectedWord, index: number, end: number, current: Int32Array, enteringBlock: boolean): void => {
		const { logical, width, registerIndex } = word;
		const id = current[logical], type = id < 0 ? word.homeType : analysis.useType(index, id);
		if (word.type !== type) {
			word.type = type;
			if (type === SsaValueType.Nil) word.typedLocation = nilLocation;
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
	// Reaching values change only at definitions/phis; type refinements change
	// only at block boundaries. Keep each range open to the end of its block,
	// shortening it when the existing SSA visitor reports a new materialization.
	const pending = new Uint8Array(frame.bases.length), changed: SelectedWord[] = [];
	let block = -1, blockEnd = 0;
	visitSsaReachingValues(graph, (index, current) => {
		const nextBlock = graph.blockForIndex[index];
		if (block !== nextBlock) {
			for (const word of changed) pending[word.logical] = 0;
			changed.length = 0;
			block = nextBlock;
			blockEnd = graph.blocks[block].end;
			for (const word of selected) observe(word, index, blockEnd, current, true);
		} else {
			for (const word of changed) {
				pending[word.logical] = 0;
				observe(word, index, blockEnd, current, false);
			}
			changed.length = 0;
		}
	}, (logical, previous, value) => {
		if (block < 0 || previous === value || pending[logical] !== 0) return;
		const word = byLogical[logical];
		if (word === undefined) return;
		pending[logical] = 1;
		changed.push(word);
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
