import { TableOperation } from '../ir_opcode';
import type { InstructionOperation } from '../ir_opcode';
import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
import type { Instruction, InstructionSet } from '../optimizer';
import type { ProgramConstant } from '../program';

export const staticLaneForbiddenOpcodeReason = (op: InstructionOperation): string | null => {
	switch (op) {
		// LOADKR only materializes an already-interned program constant selected
		// by immutable typed .rodata; it performs no table or string allocation.
		case OpCode.LOADKR:
			return null;
		case TableOperation.Get:
		case TableOperation.Set:
		case TableOperation.GetInteger:
		case TableOperation.SetInteger:
		case TableOperation.GetField:
		case TableOperation.SetField:
			return 'table dispatch';
		default:
			return null;
	}
};

const instructionLoadKReason = (instruction: Instruction, constPool: ReadonlyArray<ProgramConstant>): string | null => {
	if (instruction.op !== OpCode.LOADK) {
		return null;
	}
	if (instruction.symbolicReloc !== undefined) {
		return null;
	}
	return typeof constPool[instruction.b] === 'string' ? 'Lua string constant' : null;
};

export const assertStaticFunctionInstructionSet = (
	modulePath: string,
	symbolHandle: string,
	instructionSet: InstructionSet,
	constPool: ReadonlyArray<ProgramConstant>,
): void => {
	const instructions = instructionSet.instructions;
	for (let index = 0; index < instructions.length; index += 1) {
		const instruction = instructions[index];
		const reason = staticLaneForbiddenOpcodeReason(instruction.op) ?? instructionLoadKReason(instruction, constPool);
		if (reason !== null) {
			throw new Error(`Module function export '${modulePath}:${symbolHandle}' emits forbidden static operation: ${reason}. Const-module function exports must compile to scalar/static code using numeric and boolean constants, parameters, function-local words, static calls, branches, and memory loads/stores only.`);
		}
	}
};
