import { OpCode, OPCODE_RK_OPERANDS } from '../../../../machine/ts/spec/blua32/opcode';
import type { Instruction } from './optimizer';
import { MAX_ABX_REGISTER_A } from './wide_integer';

/** Physical instructions emitted after Lua register allocation. */
export function controlInstruction(origin: Instruction, op: OpCode, a: number, b: number, c = 0): Instruction {
	return {
		op, a, b, c, target: null, format: op === OpCode.KSMI ? 'ABx' : op === OpCode.JMP ? 'AsBx' : 'ABC',
		rkMask: OPCODE_RK_OPERANDS[op], inlineCallSites: origin.inlineCallSites,
	};
}

export function emitPhysicalOperand(instructions: Instruction[], origin: Instruction, destination: number, operand: number): void {
	if (operand >= 0) instructions.push(controlInstruction(origin, OpCode.MOV, destination, operand));
	else if (destination <= MAX_ABX_REGISTER_A)
		instructions.push({ ...controlInstruction(origin, OpCode.LOADK, destination, -1 - operand), format: 'ABx' });
	else instructions.push(controlInstruction(origin, OpCode.KSMI, destination, -1 - operand),
		controlInstruction(origin, OpCode.LOADKR, destination, destination));
}
