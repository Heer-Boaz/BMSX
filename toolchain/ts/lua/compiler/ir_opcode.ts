import { OPCODE_RK_OPERANDS, OPCODE_SCALAR_REGISTER_READS, OPCODE_WRITES_REGISTER_A, type OpCode } from '../../../../machine/ts/spec/blua32/opcode';

// Language operations exist only before guest ABI lowering, never in an instruction word.
export const enum CallOperation {
	Call = -1,
	Return = -2,
	Varargs = -3,
	ArgumentCount = -4,
	ReadCapture = -5,
	WriteCapture = -6,
	ReadLink = -7,
	ArgumentFirst = -8,
}

export const enum ReturnSource { Registers = 0, ExtraArguments = 1 }

export const enum TableOperation {
	Get = 64, Set, GetInteger, SetInteger, GetField, SetField,
}

export type InstructionOperation = OpCode | CallOperation | TableOperation;

// Operand layouts for register allocation before table operations become guest code.
export const IR_REGISTER_READS = [...OPCODE_SCALAR_REGISTER_READS, 6, 7, 2, 5, 2, 5];
export const IR_WRITES_A = [...OPCODE_WRITES_REGISTER_A, 1, 0, 1, 0, 1, 0];
export const IR_RK_OPERANDS = [...OPCODE_RK_OPERANDS, 2, 3, 0, 2, 0, 2];

export const encodeFixedValueCount = (count: number): number => count + 1;

export const decodeValueCount = (operand: number, openCount: number): number =>
	operand === 0 ? openCount : operand - 1;
