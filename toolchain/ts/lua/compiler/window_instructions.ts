import { OpCode, OPCODE_RK_OPERANDS, OPCODE_USES_BX } from '../../../../machine/ts/spec/blua32/opcode';
import type { Instruction } from './optimizer';

/** Construct a word instruction retaining the source's inline-call chain. */
export function controlInstruction(origin: Instruction, op: OpCode, a: number, b: number, c = 0): Instruction {
	const branch = op === OpCode.JMP || op === OpCode.JAL;
	return {
		op, a, b, c, target: null, format: branch ? 'AsBx' : OPCODE_USES_BX[op] ? 'ABx' : 'ABC',
		rkMask: OPCODE_RK_OPERANDS[op], inlineCallSites: origin.inlineCallSites,
	};
}

/** Preserve a pool operand's language type until physical lane selection.
 * Out-of-range LOADK destinations are materialized by the final encoder. */
export function emitOperand(instructions: Instruction[], origin: Instruction, destination: number, operand: number): void {
	if (operand >= 0) instructions.push(controlInstruction(origin, OpCode.MOV, destination, operand));
	else instructions.push(controlInstruction(origin, OpCode.LOADK, destination, -1 - operand));
}
