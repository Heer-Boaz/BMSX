import { OpCode, OPCODE_RK_OPERANDS, OPCODE_USES_BX } from '../../../../machine/ts/spec/blua32/opcode';
import type { Instruction } from './optimizer';
import { MAX_ABX_REGISTER_A } from './wide_integer';

/** Physical instructions emitted after Lua register allocation. */
export function controlInstruction(origin: Instruction, op: OpCode, a: number, b: number, c = 0): Instruction {
	const branch = op === OpCode.JMP || op === OpCode.JAL;
	return {
		op, a, b, c, target: null, format: branch ? 'AsBx' : OPCODE_USES_BX[op] ? 'ABx' : 'ABC',
		rkMask: OPCODE_RK_OPERANDS[op], inlineCallSites: origin.inlineCallSites,
	};
}

export function emitPhysicalOperand(instructions: Instruction[], origin: Instruction, destination: number, operand: number): void {
	if (operand >= 0) instructions.push(controlInstruction(origin, OpCode.MOV, destination, operand));
	else if (destination <= MAX_ABX_REGISTER_A)
		instructions.push(controlInstruction(origin, OpCode.LOADK, destination, -1 - operand));
	else instructions.push(controlInstruction(origin, OpCode.KSMI, destination, -1 - operand),
		controlInstruction(origin, OpCode.LOADKR, destination, destination));
}
