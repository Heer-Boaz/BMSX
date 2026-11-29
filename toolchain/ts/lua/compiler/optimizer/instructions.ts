import { ReturnSource, ValueMoveKind } from '../../../../../machine/ts/spec/blua32/instruction_format';
import { OpCode, decodeValueCount } from '../../../../../machine/ts/spec/blua32/opcode';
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
	fieldGrowthSlots: instruction.fieldGrowthSlots,
	freshReceiver: instruction.freshReceiver,
	literalKeyLane: instruction.literalKeyLane,
	scalarLiteralList: instruction.scalarLiteralList,
	literalArrayCapacity: instruction.literalArrayCapacity,
	literalListPrefix: instruction.literalListPrefix,
	format: instruction.format,
	rkMask: instruction.rkMask,
	target: instruction.target,
	branchTargets: instruction.branchTargets,
	callProtoIndex: instruction.callProtoIndex,
	tableConstructor: instruction.tableConstructor,
	softwareCall: instruction.softwareCall,
	borrowedPrefix: instruction.borrowedPrefix,
	readSoftwareLink: instruction.readSoftwareLink,
	inlineSupervisorWindow: instruction.inlineSupervisorWindow,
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

export const computeMaxRegister = (instructions: Instruction[]): number => {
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
			case OpCode.GETSYS:
			case OpCode.GETGL:
			case OpCode.JAL:
			case OpCode.GETUP:
			case OpCode.ARGC:
			case OpCode.MFC0:
				updateMax(instruction.a);
				break;
			case OpCode.LOADNIL:
				updateMax(instruction.a);
				updateMax(lastRegisterInRange(instruction.a, instruction.b));
				break;
			case OpCode.SETSYS:
			case OpCode.SETGL:
			case OpCode.SETUP:
			case OpCode.MTC0:
			case OpCode.JMPIF:
			case OpCode.JMPIFNOT:
			case OpCode.LOAD_MEM:
				updateMax(instruction.a);
				if (instruction.op === OpCode.LOAD_MEM && isRegisterOperand(instruction, RK_B, instruction.b)) {
					updateMax(instruction.b);
				}
				break;
			case OpCode.SVC:
				updateMax(instruction.a + Math.max(1, instruction.b) - 1);
				break;
			case OpCode.LOAD_MEM_D:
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
			case OpCode.GETI:
			case OpCode.GETFIELD:
			case OpCode.LOADKR:
			case OpCode.UNM:
			case OpCode.NOT:
			case OpCode.LEN:
			case OpCode.BNOT:
				updateMax(instruction.a);
				updateMax(instruction.b);
				break;
			case OpCode.ADD:
			case OpCode.SUB:
			case OpCode.MUL:
			case OpCode.DIV:
			case OpCode.MOD:
			case OpCode.FLOORDIV:
			case OpCode.POW:
			case OpCode.BAND:
			case OpCode.BOR:
			case OpCode.BXOR:
			case OpCode.SHL:
			case OpCode.SHR:
			case OpCode.EQ:
			case OpCode.LT:
			case OpCode.LE:
			case OpCode.GETT:
			case OpCode.SETT:
				updateMax(instruction.a);
				if (instruction.b >= 0) {
					updateMax(instruction.b);
				}
				if (instruction.c >= 0) {
					updateMax(instruction.c);
				}
				break;
			case OpCode.SETI:
			case OpCode.SETFIELD:
				updateMax(instruction.a);
				if (instruction.c >= 0) {
					updateMax(instruction.c);
				}
				break;
			case OpCode.SELF:
				updateMax(instruction.a);
				updateMax(instruction.a + 1);
				updateMax(instruction.b);
				break;
			case OpCode.ITERN:
				updateMax(instruction.a + 2);
				updateMax(lastRegisterInRange(instruction.b, instruction.c));
				break;
			case OpCode.VARARG:
				updateMax(instruction.a);
				updateMax(lastRegisterInRange(instruction.a, decodeValueCount(instruction.b, 0)));
				break;
			case OpCode.CALL:
				updateMax(instruction.a);
				updateMax(instruction.a + Math.max(decodeValueCount(instruction.b, 0), decodeValueCount(instruction.c, 0) - 1));
				break;
			case OpCode.RET:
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
	instruction.op === OpCode.CALL && instruction.tableConstructor === true;

export const isPureInstruction = (instruction: Instruction): boolean => {
	if (instruction.op === OpCode.MOV && instruction.c !== ValueMoveKind.Copy) return false;
	switch (instruction.op) {
		case OpCode.MOV:
		case OpCode.KNIL:
		case OpCode.KFALSE:
		case OpCode.KTRUE:
		case OpCode.K0:
		case OpCode.K1:
		case OpCode.KSMI:
		case OpCode.LOADK:
		case OpCode.LOADKR:
		case OpCode.LOADNIL:
		case OpCode.NOT:
		case OpCode.GETUP:
		case OpCode.ARGC:
		case OpCode.VARARG:
			return true;
		case OpCode.CALL:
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
