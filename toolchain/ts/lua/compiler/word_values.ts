import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { ValueTag } from '../../../../machine/ts/spec/blua32/value_tag';
import type { Instruction } from './optimizer';
import { SsaValueType, WordValueWidth, wordValueWidth } from './optimizer/value_types';
import { controlInstruction } from './window_instructions';

export type WordValueLocation = { slot: number; width: WordValueWidth };

export function wordValueTag(type: SsaValueType): ValueTag {
	switch (type) {
		case SsaValueType.Nil: return ValueTag.Nil;
		case SsaValueType.Integer: return ValueTag.Integer;
		case SsaValueType.Float: return ValueTag.Float;
		case SsaValueType.String: return ValueTag.String;
		case SsaValueType.Table: return ValueTag.Table;
		case SsaValueType.Closure: return ValueTag.Closure;
		case SsaValueType.Thread: return ValueTag.Thread;
		case SsaValueType.CodeFunction: return ValueTag.CodeFunction;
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
	if (type === SsaValueType.Boolean || type === SsaValueType.Nil)
		rows.push(controlInstruction(origin, OpCode.K0, target, 0));
	else if (target !== from.slot)
		rows.push(controlInstruction(origin, OpCode.MOV, target, from.slot));
}
