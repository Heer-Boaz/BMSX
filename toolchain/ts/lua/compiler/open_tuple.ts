import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import type { Instruction } from './optimizer';
import { controlInstruction } from './window_instructions';

/**
 * End of an open value tuple, one past its last slot, relative to the
 * consumer's register basis. An open producer (a call with open results or an
 * open vararg) is always the instruction immediately before its consumer, so
 * the compiler hands this location from one lowering to the next. The CPU
 * keeps no register top.
 */
export type OpenTupleEnd = { readonly register: number; readonly suffix?: { readonly startRegister: number; readonly home: number } } | { readonly constant: number };

export function emitOpenTupleEnd(rows: Instruction[], origin: Instruction, destination: number, end: OpenTupleEnd | undefined): void {
	if (end === undefined) throw new Error('An open tuple consumer has no adjacent open producer.');
	if ('constant' in end) rows.push(controlInstruction(origin, OpCode.KSMI, destination, end.constant));
	else if (end.register !== destination) rows.push(controlInstruction(origin, OpCode.MOV, destination, end.register));
}
