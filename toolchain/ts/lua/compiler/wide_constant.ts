import {
	BASE_OPERAND_A_BITS, BASE_OPERAND_BC_BITS, EXT_A_BITS, EXT_B_BITS, EXT_C_BITS,
	INSTRUCTION_BYTES, MAX_LOW_OPERAND, MAX_OPERAND_BITS, writeInstruction,
} from '../../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { encodeWideIntegerLoad } from './wide_integer';

/** Materialize a physical constant word in its destination alone. Keeping
 * LOADK logical until this point lets ABI lowering publish its actual tag. */
export function encodeWideConstantLoad(register: number, constantIndex: number, skipTarget: boolean): Uint8Array {
	const index = encodeWideIntegerLoad(register, constantIndex, false);
	const wordCount = index.byteLength / INSTRUCTION_BYTES + 2;
	const bytes = new Uint8Array((wordCount + (skipTarget ? 2 : 0)) * INSTRUCTION_BYTES);
	let cursor = 0;
	if (skipTarget) {
		// Both index materialization and LOADKR belong to one skipped load.
		writeInstruction(bytes, cursor++, OpCode.JMP, 0, 0, 1);
		writeInstruction(bytes, cursor++, OpCode.JMP, 0, wordCount >>> MAX_OPERAND_BITS, wordCount & MAX_LOW_OPERAND);
	}
	bytes.set(index, cursor * INSTRUCTION_BYTES);
	cursor += index.byteLength / INSTRUCTION_BYTES;
	const low = register & MAX_LOW_OPERAND;
	const extA = ((register >>> MAX_OPERAND_BITS) & ((1 << EXT_A_BITS) - 1)) << (EXT_B_BITS + EXT_C_BITS);
	const extB = ((register >>> MAX_OPERAND_BITS) & ((1 << EXT_B_BITS) - 1)) << EXT_C_BITS;
	writeInstruction(bytes, cursor++, OpCode.WIDE, register >>> BASE_OPERAND_A_BITS, register >>> BASE_OPERAND_BC_BITS, 0);
	writeInstruction(bytes, cursor, OpCode.LOADKR, low, low, 0, extA | extB);
	return bytes;
}
