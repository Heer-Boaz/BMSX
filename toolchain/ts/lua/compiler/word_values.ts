import type { WordLanes } from './optimizer/word_frame';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { ValueTag } from '../../../../machine/ts/spec/blua32/value_tag';
import type { Instruction } from './optimizer';
import { SsaValueType, WordValueWidth, wordValueWidth, nullableWordReference } from './optimizer/value_types';
import { controlInstruction } from './window_instructions';

export type WordValueLocation = { slot: number; width: WordValueWidth };

export function wordValueTag(type: SsaValueType): ValueTag {
	switch (type & ~SsaValueType.Nil || type) {
		case SsaValueType.Nil: return ValueTag.Nil;
		case SsaValueType.Callable: return ValueTag.Nil; // Reserved companion only; a callable handle has no dynamic tag.
		case SsaValueType.Integer: return ValueTag.Integer;
		// Ordinary capture/activation storage may require a pair even for a
		// statically unsigned scalar. This is its nonroot carrier only; source
		// checking forbids turning that typed lane into a dynamic Value.
		case SsaValueType.Unsigned: return ValueTag.Integer;
		case SsaValueType.Word: case SsaValueType.Address: return ValueTag.Integer;
		case SsaValueType.Float: return ValueTag.Float;
		case SsaValueType.String: return ValueTag.String;
		case SsaValueType.Table: return ValueTag.Table;
		case SsaValueType.Closure: return ValueTag.Closure;
		case SsaValueType.Thread: return ValueTag.Thread;
		case SsaValueType.CodeFunction: return ValueTag.CodeFunction;
		case SsaValueType.Record: return ValueTag.Record;
		case SsaValueType.Array: return ValueTag.Array;
		default: throw new Error('BLua32 word has no fixed payload tag.');
	}
}

/** Lower blua32.tag to a constant, the software tag lane, or a Boolean
 * conversion. A proof can eliminate the tag read even for a boxed home. */
export function emitWordValueTag(
	rows: Instruction[], origin: Instruction, target: number, from: WordValueLocation,
	type: SsaValueType, scratch: number,
): void {
	if (type === SsaValueType.Nil) {
		rows.push(controlInstruction(origin, OpCode.K0, target, 0));
	} else if (type === SsaValueType.Boolean && from.width === WordValueWidth.Single) {
		rows.push(controlInstruction(origin, OpCode.K1, scratch, 0),
			controlInstruction(origin, OpCode.ADD, target, from.slot, scratch));
	} else if (nullableWordReference(type)) {
		rows.push(controlInstruction(origin, OpCode.K0, scratch, 0),
			controlInstruction(origin, OpCode.IEQ, 0, from.slot, scratch),
			controlInstruction(origin, OpCode.KSMI, scratch, wordValueTag(type)));
		if (target !== scratch) rows.push(controlInstruction(origin, OpCode.MOV, target, scratch));
	} else if (type !== SsaValueType.Boolean && wordValueWidth(type) === WordValueWidth.Single) {
		rows.push(controlInstruction(origin, OpCode.KSMI, target, wordValueTag(type)));
	} else if (target !== from.slot + 1) {
		rows.push(controlInstruction(origin, OpCode.MOV, target, from.slot + 1));
	}
}

/** Lower blua32.payload: unboxed Booleans use 0/1, but their dynamic
 * payload is zero; true and false differ only in the software tag. */
export function emitWordValuePayload(
	rows: Instruction[], origin: Instruction, target: number, from: WordValueLocation, type: SsaValueType,
): void {
	if (from.width !== WordValueWidth.Pair && (type === SsaValueType.Boolean || type === SsaValueType.Nil))
		rows.push(controlInstruction(origin, OpCode.K0, target, 0));
	else if (target !== from.slot)
		rows.push(controlInstruction(origin, OpCode.MOV, target, from.slot));
}

/** Write a dynamic argument or result from its allocated home. In particular,
 * a Boolean in a single lane must contribute its tag before zeroing the
 * destination payload if the transfer is in place. */
export function emitWordValuePair(
	rows: Instruction[], origin: Instruction, target: number, from: WordValueLocation,
	type: SsaValueType, scratch: number,
): void {
	if ((type & ~SsaValueType.Nil) === SsaValueType.Callable) {
		if (target !== from.slot) rows.push(controlInstruction(origin, OpCode.MOV, target, from.slot));
		rows.push(controlInstruction(origin, OpCode.K0, target + 1, 0));
		return;
	}
	if (target + 1 === from.slot && (from.width === WordValueWidth.Pair || type !== SsaValueType.Boolean)) {
		emitWordValuePayload(rows, origin, target, from, type);
		emitWordValueTag(rows, origin, target + 1, from, type, scratch);
	} else {
		emitWordValueTag(rows, origin, target + 1, from, type, scratch);
		emitWordValuePayload(rows, origin, target, from, type);
	}
}

/** The call control prefix has the decoded runtime pair, separate from typed argument homes. */
export function emitWordCallablePair(rows: Instruction[], origin: Instruction, target: number, from: WordValueLocation,
	type: SsaValueType, scratch: number): void {
	if ((type & ~SsaValueType.Nil) !== SsaValueType.Callable) {
		emitWordValuePair(rows, origin, target, from, type, scratch); return;
	}
	if (target !== from.slot) rows.push(controlInstruction(origin, OpCode.MOV, target, from.slot));
	rows.push(controlInstruction(origin, OpCode.K1, scratch, 0),
		controlInstruction(origin, OpCode.BAND, target + 1, target, scratch),
		controlInstruction(origin, OpCode.K0, scratch, 0),
		controlInstruction(origin, OpCode.IEQ, 1, target + 1, scratch));
	const closure = controlInstruction(origin, OpCode.JMP, 0, 0); rows.push(closure);
	rows.push(controlInstruction(origin, OpCode.KSMI, scratch, -2),
		controlInstruction(origin, OpCode.BAND, target, target, scratch),
		controlInstruction(origin, OpCode.KSMI, target + 1, ValueTag.CodeFunction));
	const done = controlInstruction(origin, OpCode.JMP, 0, 0); rows.push(done);
	closure.target = rows.length;
	rows.push(controlInstruction(origin, OpCode.KSMI, target + 1, ValueTag.Closure));
	done.target = rows.length;
}

/** Emit parallel moves between ordered, internally disjoint source and
 * destination spans. When an output ends at or below its input end it
 * cannot overwrite any later input. All remaining outputs can then move
 * backwards. The direction can change more than once across a frame record. */
function emitOrderedMoves(count: number, movesLeft: (i: number) => boolean, write: (i: number) => void): void {
	for (let i = 0; i < count; ++i) if (movesLeft(i)) write(i);
	for (let i = count - 1; i >= 0; --i) if (!movesLeft(i)) write(i);
}

export function emitWordTuple(
	rows: Instruction[], origin: Instruction, frame: WordLanes, first: number,
	target: number, count: number, scratch: number, sourceBase = 0,
): void {
	const write = (i: number) => {
		const slot = first + i;
		emitWordValuePair(rows, origin, target + 2 * i,
			{ slot: sourceBase + frame.bases[slot], width: frame.widths[slot] }, frame.homeTypes[slot], scratch);
	};
	emitOrderedMoves(count, i => target + 2 * (i + 1) <= sourceBase + frame.bases[first + i] + frame.widths[first + i], write);
}

/** A declared firmware word parameter observes the payload, independent of
 * whether its language caller keeps that value in one lane or a pair. */
export function emitWordPayloadTuple(
	rows: Instruction[], origin: Instruction, frame: WordLanes, first: number,
	target: number, count: number, sourceBase = 0,
): void {
	const write = (i: number) => {
		const slot = first + i;
		emitWordValuePayload(rows, origin, target + i,
			{ slot: sourceBase + frame.bases[slot], width: frame.widths[slot] }, frame.homeTypes[slot]);
	};
	emitOrderedMoves(count, i => target + i + 1 <= sourceBase + frame.bases[first + i] + frame.widths[first + i], write);
}

export function emitDirectTuple(rows: Instruction[], origin: Instruction, caller: WordLanes, first: number,
	callee: WordLanes, base: number, supplied: number, wanted: number, scratch: number, sourceBase = 0, targetFirst = 0): void {
	const copied = Math.min(supplied, wanted);
	const write = (n: number) => {
		const slot = first + n, source = sourceBase + caller.bases[slot], target = base + callee.bases[targetFirst + n];
		if (callee.widths[targetFirst + n] === WordValueWidth.Pair)
			emitWordValuePair(rows, origin, target, { slot: source, width: caller.widths[slot] }, caller.homeTypes[slot], scratch);
		else if (callee.widths[targetFirst + n] === WordValueWidth.Single) {
			if (caller.widths[slot] === WordValueWidth.NoWord)
				rows.push(controlInstruction(origin, OpCode.K0, target, 0));
			else if (callee.homeTypes[targetFirst + n] === SsaValueType.Boolean && caller.widths[slot] === WordValueWidth.Pair)
				rows.push(controlInstruction(origin, OpCode.K1, scratch, 0),
					controlInstruction(origin, OpCode.SUB, target, source + 1, scratch));
			else if (target !== source) rows.push(controlInstruction(origin, OpCode.MOV, target, source));
		}
	};
	const left = (n: number) => base + callee.bases[targetFirst + n] + callee.widths[targetFirst + n] <= sourceBase + caller.bases[first + n] + caller.widths[first + n];
	emitOrderedMoves(copied, left, write);
	for (let n = copied; n < wanted; ++n)
		for (let w = 0; w < callee.widths[targetFirst + n]; ++w)
			rows.push(controlInstruction(origin, OpCode.K0, base + callee.bases[targetFirst + n] + w, 0));
}
