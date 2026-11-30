import { ValueOperation, NumericOperation, MemoryOperation, TableOperation, ReturnSource, CallOperation, decodeValueCount } from '../ir_opcode';
import { ValueMoveKind } from '../../../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
import type { SourceRange } from '../../source_range';
import { cloneSourceRange } from '../source_range';
import type { Instruction } from './index';

const RK_B = 1;

export const isRegisterOperand = (instruction: Instruction, rkBit: number, operand: number): boolean =>
	(instruction.rkMask & rkBit) === 0 || operand >= 0;

const lastRegisterInRange = (base: number, count: number): number => base + Math.max(count - 1, 0);

export const cloneInstruction = (instruction: Instruction): Instruction => ({
	op: instruction.op,
	a: instruction.a,
	b: instruction.b,
	c: instruction.c,
	disp: instruction.disp,
	binary32Store: instruction.binary32Store,
	languageArithmetic: instruction.languageArithmetic,
	numericOrderOnly: instruction.numericOrderOnly,
	fieldGrowthSlots: instruction.fieldGrowthSlots,
	freshReceiver: instruction.freshReceiver,
	literalKeyLane: instruction.literalKeyLane,
	scalarLiteralList: instruction.scalarLiteralList,
	literalArrayCapacity: instruction.literalArrayCapacity,
	format: instruction.format,
	rkMask: instruction.rkMask,
	target: instruction.target,
	branchTargets: instruction.branchTargets,
	callProtoIndex: instruction.callProtoIndex,
	retainCall: instruction.retainCall,
	tableConstructor: instruction.tableConstructor,
	softwarePairSelection: instruction.softwarePairSelection,
	softwareCall: instruction.softwareCall,
	softwareResultTag: instruction.softwareResultTag,
	valueResultType: instruction.valueResultType,
	callResultTypes: instruction.callResultTypes,
	directResultTypes: instruction.directResultTypes,
	borrowedPairs: instruction.borrowedPairs,
	inlineSupervisorWindow: instruction.inlineSupervisorWindow,
	resumableSupervisorCall: instruction.resumableSupervisorCall,
	boundFunctionProto: instruction.boundFunctionProto,
	unknownFunctionBinding: instruction.unknownFunctionBinding,
	symbolicReloc: instruction.symbolicReloc,
	statementRange: instruction.statementRange,
	resumeRange: instruction.resumeRange,
	resumeId: instruction.resumeId,
	inlineCallSites: instruction.inlineCallSites,
});

export function duplicateStatementRange(
	range: SourceRange,
	statementRanges: Map<SourceRange, SourceRange>,
): SourceRange {
	let duplicate = statementRanges.get(range);
	if (duplicate === undefined) {
		duplicate = cloneSourceRange(range);
		statementRanges.set(range, duplicate);
	}
	return duplicate;
}

export function cloneDuplicatedInstruction(
	instruction: Instruction,
	statementRanges: Map<SourceRange, SourceRange>,
): Instruction {
	const duplicate = cloneInstruction(instruction);
	if (duplicate.statementRange !== undefined) {
		duplicate.statementRange = duplicateStatementRange(
			duplicate.statementRange,
			statementRanges,
		);
	}
	if (duplicate.resumeRange !== undefined) {
		duplicate.resumeRange = duplicateStatementRange(
			duplicate.resumeRange,
			statementRanges,
		);
	}
	return duplicate;
}

export const computeMaxRegister = (instructions: readonly Instruction[]): number => {
	let maxRegister = 0;
	const updateMax = (register: number): void => {
		if (register > maxRegister) {
			maxRegister = register;
		}
	};
	for (const instruction of instructions) {
		switch (instruction.op) {
			case OpCode.JREG:
				updateMax(instruction.a);
				if (instruction.c === 1) updateMax(instruction.b);
				break;
			case OpCode.KNIL:
			case OpCode.KFALSE:
			case OpCode.KTRUE:
			case OpCode.K0:
			case OpCode.K1:
			case OpCode.KSMI:
			case OpCode.LOADK:
			case OpCode.JAL:
			case CallOperation.ReadCapture:
			case CallOperation.ReadCallable: case CallOperation.ReadLink:
			case CallOperation.ArgumentCount:
			case OpCode.MFC0:
				updateMax(instruction.a);
				break;
			case OpCode.LOADNIL:
				updateMax(instruction.a);
				updateMax(lastRegisterInRange(instruction.a, instruction.b));
				break;
			case CallOperation.WriteCapture:
			case OpCode.MTC0:
			case OpCode.LOAD_MEM:
				updateMax(instruction.a);
				if (instruction.op === OpCode.LOAD_MEM && isRegisterOperand(instruction, RK_B, instruction.b)) {
					updateMax(instruction.b);
				}
				break;
			case OpCode.SVC:
				updateMax(instruction.a + Math.max(1, instruction.b) - 1);
				break;
			case MemoryOperation.ReadPair:
			case OpCode.LOAD_MEM_D:
			case MemoryOperation.CopyPair:
			case OpCode.STORE_MEM_D:
				updateMax(instruction.a);
				updateMax(instruction.b);
				break;
			case OpCode.STORE_MEM_WORDS:
				updateMax(instruction.a);
				updateMax(lastRegisterInRange(instruction.a, instruction.c));
				if (isRegisterOperand(instruction, RK_B, instruction.b)) {
					updateMax(instruction.b);
				}
				break;
			case OpCode.STORE_MEM_WORDS_D:
				updateMax(instruction.a);
				updateMax(lastRegisterInRange(instruction.a, instruction.c));
				updateMax(instruction.b);
				break;
			case OpCode.MOV:
			case TableOperation.GetInteger:
			case TableOperation.GetField:
			case OpCode.LOADKR:
			case NumericOperation.Negate: case ValueOperation.FromPayload: case OpCode.FNEG: case OpCode.ITOF: case OpCode.FTOI:


			case NumericOperation.BitwiseNot: case OpCode.BNOT:
				updateMax(instruction.a);
				updateMax(instruction.b);
				break;
			case NumericOperation.FloorDivide: case NumericOperation.Modulus: case NumericOperation.Divide:
			case OpCode.ADD:
			case OpCode.SUB:
			case OpCode.MUL:
			case ValueOperation.FromWords:
			case OpCode.FADD: case OpCode.FSUB: case OpCode.FMUL: case OpCode.FDIV:
			case OpCode.MOD:
			case OpCode.FLOORDIV:

			case NumericOperation.BitwiseAnd: case OpCode.BAND:
			case NumericOperation.BitwiseOr: case OpCode.BOR:
			case NumericOperation.BitwiseXor: case OpCode.BXOR:
			case NumericOperation.ShiftLeft: case OpCode.SHL:
			case NumericOperation.ShiftRight: case OpCode.SHR:
			case NumericOperation.Equal:
			case NumericOperation.Less:
			case NumericOperation.LessEqual:
			case OpCode.FEQ: case OpCode.FLT: case OpCode.FLE:
			case OpCode.IEQ: case OpCode.ILT: case OpCode.ILE: case OpCode.LTU: case OpCode.LEU:
			case TableOperation.Get:
			case TableOperation.Set:
				updateMax(instruction.a);
				if (instruction.b >= 0) {
					updateMax(instruction.b);
				}
				if (instruction.c >= 0) {
					updateMax(instruction.c);
				}
				break;
			case TableOperation.SetInteger:
			case TableOperation.SetField:
				updateMax(instruction.a);
				if (instruction.c >= 0) {
					updateMax(instruction.c);
				}
				break;
			case CallOperation.Varargs:
				updateMax(instruction.a);
				updateMax(lastRegisterInRange(instruction.a, decodeValueCount(instruction.b, 0)));
				break;
			case CallOperation.Call:
				updateMax(instruction.a);
				updateMax(instruction.a + Math.max(decodeValueCount(instruction.b, 0), decodeValueCount(instruction.c, 0) - 1));
				break;
			case CallOperation.Return:
				updateMax(instruction.c === ReturnSource.ExtraArguments
					? instruction.a : lastRegisterInRange(instruction.a, decodeValueCount(instruction.b, 0)));
				break;
			case OpCode.STORE_MEM:
				updateMax(instruction.a);
				if (isRegisterOperand(instruction, RK_B, instruction.b)) {
					updateMax(instruction.b);
				}
				break;
			default:
				break;
		}
	}
	return maxRegister;
};

// A dead result is not permission to remove an instruction that can raise a Lua fault.
export const createsTable = (instruction: Instruction): boolean =>
	instruction.op === CallOperation.Call && instruction.tableConstructor === true;

export const isPureInstruction = (instruction: Instruction): boolean => {
	if (instruction.op === OpCode.MOV) return instruction.c === ValueMoveKind.Copy
		|| instruction.c === ValueMoveKind.Tag || instruction.c === ValueMoveKind.Payload
		|| instruction.c === ValueMoveKind.FloatFromBits;
	switch (instruction.op) {
		case OpCode.ADD: case OpCode.SUB: case OpCode.MUL:
			return !instruction.languageArithmetic;
		case OpCode.BAND: case OpCode.BOR: case OpCode.BXOR:
		case OpCode.SHL: case OpCode.SHR: case OpCode.BNOT:
			return true;
		case OpCode.KNIL:
		case OpCode.KFALSE:
		case OpCode.KTRUE:
		case OpCode.K0:
		case OpCode.K1:
		case OpCode.KSMI:
		case OpCode.LOADK:
		case OpCode.LOADKR:
		case OpCode.LOADNIL:

		case CallOperation.ReadCapture:
		case CallOperation.ReadCallable: case CallOperation.ReadLink:
		case CallOperation.ArgumentCount:
		case CallOperation.Varargs:
			return true;
		case CallOperation.Call:
			return createsTable(instruction) || instruction.boundFunctionProto !== undefined;
		default:
			return false;
	}
};

export const pushRegister = (registers: number[], register: number): void => {
	if (register >= 0) {
		registers.push(register);
	}
};

export const pushRegisterRange = (registers: number[], base: number, count: number): void => {
	for (let offset = 0; offset < count; offset += 1) {
		pushRegister(registers, base + offset);
	}
};
