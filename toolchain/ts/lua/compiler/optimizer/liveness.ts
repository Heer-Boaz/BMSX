import { ValueOperation, NumericOperation, MemoryOperation, TableOperation, ReturnSource, CallOperation, decodeValueCount } from '../ir_opcode';
import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
import { buildBasicBlocks, buildBlockGraph, type Block } from '../control_flow';
import type { UpvalueDesc } from '../program';
import type { Instruction } from './index';
import { isRegisterOperand } from './instructions';

const RK_B = 1;
const RK_C = 2;

type RegisterVisitor<T> = (state: T, register: number) => void;

export type ClosureUpvalueResolver = (protoIndex: number) => ReadonlyArray<UpvalueDesc>;

function visitRegister<T>(state: T, visitor: RegisterVisitor<T>, register: number): void {
	if (register >= 0) {
		visitor(state, register);
	}
}

function visitRegisterRange<T>(state: T, visitor: RegisterVisitor<T>, base: number, count: number): void {
	for (let offset = 0; offset < count; offset += 1) {
		visitRegister(state, visitor, base + offset);
	}
}

export function visitInstructionOpenUpvalueRegisters<T>(
	instruction: Instruction,
	maxRegister: number,
	resolveClosureUpvalues: ClosureUpvalueResolver,
	state: T,
	visitor: RegisterVisitor<T>,
): void {
	if (instruction.unknownFunctionBinding) {
		visitRegisterRange(state, visitor, 0, maxRegister + 1);
		return;
	}
	const proto = instruction.boundFunctionProto;
	if (proto === undefined) return;
	const upvalues = resolveClosureUpvalues(proto);
	for (let index = 0; index < upvalues.length; index += 1) {
		const upvalue = upvalues[index];
		if (upvalue.inStack) {
			visitRegister(state, visitor, upvalue.index);
		}
	}
}

export function visitInstructionUses<T>(
	instruction: Instruction,
	maxRegister: number,
	resolveClosureUpvalues: ClosureUpvalueResolver,
	state: T,
	visitor: RegisterVisitor<T>,
): void {
	switch (instruction.op) {
		case OpCode.JREG:
			visitRegister(state, visitor, instruction.a);
			break;
		case OpCode.MOV:
		case NumericOperation.Negate: case ValueOperation.FromPayload: case OpCode.FNEG: case OpCode.ITOF: case OpCode.FTOI:


		case NumericOperation.BitwiseNot: case OpCode.BNOT:
			visitRegister(state, visitor, instruction.b);
			break;
		case CallOperation.WriteCapture:
		case OpCode.MTC0:
			visitRegister(state, visitor, instruction.a);
			break;
		case OpCode.SVC:
			visitRegisterRange(state, visitor, instruction.a, Math.max(1, instruction.b));
			break;
		case OpCode.LOADKR:
		case MemoryOperation.ReadPair:
		case OpCode.LOAD_MEM_D:
			visitRegister(state, visitor, instruction.b);
			break;
		case OpCode.STORE_MEM_D:
			visitRegister(state, visitor, instruction.a);
			visitRegister(state, visitor, instruction.b);
			break;
		case OpCode.STORE_MEM_WORDS_D:
			visitRegisterRange(state, visitor, instruction.a, instruction.c);
			visitRegister(state, visitor, instruction.b);
			break;
		case TableOperation.GetInteger:
		case TableOperation.GetField:
			visitRegister(state, visitor, instruction.b);
			break;
		case TableOperation.Get:
			visitRegister(state, visitor, instruction.b);
			if (isRegisterOperand(instruction, RK_C, instruction.c)) {
				visitRegister(state, visitor, instruction.c);
			}
			break;
		case TableOperation.SetInteger:
		case TableOperation.SetField:
			visitRegister(state, visitor, instruction.a);
			if (isRegisterOperand(instruction, RK_C, instruction.c)) {
				visitRegister(state, visitor, instruction.c);
			}
			break;
		case TableOperation.Set:
			visitRegister(state, visitor, instruction.a);
			if (isRegisterOperand(instruction, RK_B, instruction.b)) {
				visitRegister(state, visitor, instruction.b);
			}
			if (isRegisterOperand(instruction, RK_C, instruction.c)) {
				visitRegister(state, visitor, instruction.c);
			}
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
			if (isRegisterOperand(instruction, RK_B, instruction.b)) {
				visitRegister(state, visitor, instruction.b);
			}
			if (isRegisterOperand(instruction, RK_C, instruction.c)) {
				visitRegister(state, visitor, instruction.c);
			}
			break;
		case OpCode.LOAD_MEM:
			visitRegister(state, visitor, instruction.b);
			break;
		case MemoryOperation.CopyPair:
		case OpCode.STORE_MEM:
			visitRegister(state, visitor, instruction.a);
			visitRegister(state, visitor, instruction.b);
			break;
		case OpCode.STORE_MEM_WORDS:
			visitRegisterRange(state, visitor, instruction.a, instruction.c);
			visitRegister(state, visitor, instruction.b);
			break;
		case CallOperation.Call: {
			const count = decodeValueCount(instruction.b, maxRegister - instruction.a);
			const borrowed = instruction.borrowedPairs ?? 0;
			visitRegisterRange(state, visitor, instruction.a - borrowed, borrowed + count + 1);
			visitInstructionOpenUpvalueRegisters(instruction, maxRegister, resolveClosureUpvalues, state, visitor);
			break;
		}
		case CallOperation.Return: {
			const count = instruction.c === ReturnSource.ExtraArguments
				? 1 : decodeValueCount(instruction.b, maxRegister - instruction.a + 1);
			visitRegisterRange(state, visitor, instruction.a, count);
			break;
		}
		default:
			break;
	}
}

export function visitInstructionDefs<T>(
	instruction: Instruction,
	maxRegister: number,
	state: T,
	visitor: RegisterVisitor<T>,
): void {
	switch (instruction.op) {
		case OpCode.JREG:
			if (instruction.c !== 0) visitRegister(state, visitor, instruction.b);
			break;
		case OpCode.MOV:
		case OpCode.KNIL:
		case OpCode.KFALSE:
		case OpCode.KTRUE:
		case OpCode.K0:
		case OpCode.K1:
		case OpCode.KSMI:
		case OpCode.LOADK:
		case OpCode.LOADKR:
		case TableOperation.GetInteger:
		case TableOperation.GetField:
		case TableOperation.Get:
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
		case NumericOperation.Negate: case ValueOperation.FromPayload: case OpCode.FNEG: case OpCode.ITOF: case OpCode.FTOI:


		case NumericOperation.BitwiseNot: case OpCode.BNOT:
		case OpCode.JAL:
		case CallOperation.ReadCapture:
		case OpCode.LOAD_MEM:
		case MemoryOperation.ReadPair:
		case OpCode.LOAD_MEM_D:
		case CallOperation.ReadCallable: case CallOperation.ReadLink:
		case CallOperation.ArgumentCount:
		case OpCode.MFC0:
			visitRegister(state, visitor, instruction.a);
			break;
		case OpCode.SVC:
			visitRegisterRange(state, visitor, instruction.a, instruction.b);
			break;
		case OpCode.LOADNIL:
			visitRegisterRange(state, visitor, instruction.a, instruction.b);
			break;
		case CallOperation.Varargs: {
			const count = decodeValueCount(instruction.b, maxRegister - instruction.a + 1);
			visitRegisterRange(state, visitor, instruction.a, count);
			break;
		}
		case CallOperation.Call: {
			const count = maxRegister - instruction.a + 1;
			visitRegisterRange(state, visitor, instruction.a, count);
			break;
		}
		default:
			break;
	}
}

function appendRegister(registers: number[], register: number): void {
	registers.push(register);
}

export function collectInstructionUses(
	instruction: Instruction,
	maxRegister: number,
	resolveClosureUpvalues: ClosureUpvalueResolver,
): number[] {
	const uses: number[] = [];
	visitInstructionUses(instruction, maxRegister, resolveClosureUpvalues, uses, appendRegister);
	return uses;
}

export function collectInstructionDefs(instruction: Instruction, maxRegister: number): number[] {
	const defs: number[] = [];
	visitInstructionDefs(instruction, maxRegister, defs, appendRegister);
	return defs;
}

type BlockUseState = {
	use: Uint8Array;
	def: Uint8Array;
};

function markBlockUse(state: BlockUseState, register: number): void {
	if (state.def[register] === 0) {
		state.use[register] = 1;
	}
}

function markBlockDef(state: BlockUseState, register: number): void {
	state.def[register] = 1;
}

function clearLiveRegister(live: Uint8Array, register: number): void {
	live[register] = 0;
}

function markLiveRegister(live: Uint8Array, register: number): void {
	live[register] = 1;
}

export function computeBlockLiveOut(
	instructions: readonly Instruction[],
	blocks: Block[],
	successors: number[][],
	maxRegister: number,
	resolveClosureUpvalues: ClosureUpvalueResolver,
): Uint8Array[] {
	if (blocks.length === 0) {
		return [];
	}
	const registerCount = maxRegister + 1;
	const blockUse: Uint8Array[] = new Array(blocks.length);
	const blockDef: Uint8Array[] = new Array(blocks.length);
	const liveIn: Uint8Array[] = new Array(blocks.length);
	const liveOut: Uint8Array[] = new Array(blocks.length);

	for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
		blockUse[blockIndex] = new Uint8Array(registerCount);
		blockDef[blockIndex] = new Uint8Array(registerCount);
		liveIn[blockIndex] = new Uint8Array(registerCount);
		liveOut[blockIndex] = new Uint8Array(registerCount);
	}
	const blockState: BlockUseState = { use: blockUse[0], def: blockDef[0] };
	for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
		const block = blocks[blockIndex];
		blockState.use = blockUse[blockIndex];
		blockState.def = blockDef[blockIndex];
		for (let index = block.start; index < block.end; index += 1) {
			visitInstructionUses(
				instructions[index],
				maxRegister,
				resolveClosureUpvalues,
				blockState,
				markBlockUse,
			);
			visitInstructionDefs(instructions[index], maxRegister, blockState, markBlockDef);
		}
	}

	const nextOut = new Uint8Array(registerCount);
	let changed = true;
	while (changed) {
		changed = false;
		for (let blockIndex = blocks.length - 1; blockIndex >= 0; blockIndex -= 1) {
			const out = liveOut[blockIndex];
			nextOut.fill(0);
			const nextBlocks = successors[blockIndex];
			for (let successorIndex = 0; successorIndex < nextBlocks.length; successorIndex += 1) {
				const successorIn = liveIn[nextBlocks[successorIndex]];
				for (let register = 0; register < registerCount; register += 1) {
					if (successorIn[register] !== 0) {
						nextOut[register] = 1;
					}
				}
			}
			for (let register = 0; register < registerCount; register += 1) {
				if (out[register] !== nextOut[register]) {
					out[register] = nextOut[register];
					changed = true;
				}
			}
			const use = blockUse[blockIndex];
			const def = blockDef[blockIndex];
			const inSet = liveIn[blockIndex];
			for (let register = 0; register < registerCount; register += 1) {
				const nextIn = use[register] !== 0 || (out[register] !== 0 && def[register] === 0) ? 1 : 0;
				if (inSet[register] !== nextIn) {
					inSet[register] = nextIn;
					changed = true;
				}
			}
		}
	}
	return liveOut;
}

export function computeBlockOpenUpvaluesIn(
	instructions: readonly Instruction[],
	blocks: Block[],
	predecessors: number[][],
	maxRegister: number,
	resolveClosureUpvalues: ClosureUpvalueResolver,
): Uint8Array[] {
	if (blocks.length === 0) {
		return [];
	}
	const registerCount = maxRegister + 1;
	const blockOpens: Uint8Array[] = new Array(blocks.length);
	const openIn: Uint8Array[] = new Array(blocks.length);
	for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
		const opens = new Uint8Array(registerCount);
		blockOpens[blockIndex] = opens;
		openIn[blockIndex] = new Uint8Array(registerCount);
		const block = blocks[blockIndex];
		for (let index = block.start; index < block.end; index += 1) {
			visitInstructionOpenUpvalueRegisters(
				instructions[index],
				maxRegister,
				resolveClosureUpvalues,
				opens,
				markLiveRegister,
			);
		}
	}

	const nextIn = new Uint8Array(registerCount);
	let changed = true;
	while (changed) {
		changed = false;
		for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
			nextIn.fill(0);
			const previousBlocks = predecessors[blockIndex];
			for (let predecessorIndex = 0; predecessorIndex < previousBlocks.length; predecessorIndex += 1) {
				const predecessor = previousBlocks[predecessorIndex];
				const predecessorIn = openIn[predecessor];
				const predecessorOpens = blockOpens[predecessor];
				const exit = instructions[blocks[predecessor].end - 1];
				const limit = exit.op === OpCode.JMP && exit.a !== 0 ? Math.min(registerCount, exit.a - 1) : registerCount;
				for (let register = 0; register < limit; register += 1) {
					if (predecessorIn[register] !== 0 || predecessorOpens[register] !== 0) {
						nextIn[register] = 1;
					}
				}
			}
			const inSet = openIn[blockIndex];
			for (let register = 0; register < registerCount; register += 1) {
				const next = nextIn[register];
				if (inSet[register] !== next) {
					inSet[register] = next;
					changed = true;
				}
			}
		}
	}
	return openIn;
}

/** The optional visitor borrows each live set in descending instruction order. */
export function computeInstructionLivenessAt(
	instructions: readonly Instruction[],
	maxRegister: number,
	instructionIndices: ReadonlyArray<number>,
	resolveClosureUpvalues: ClosureUpvalueResolver,
	position: 'in' | 'out',
	visit?: (instructionIndex: number, live: Uint8Array) => void,
): Uint8Array[] {
	if (instructionIndices.length === 0 && visit === undefined) {
		return [];
	}
	const blocks = buildBasicBlocks(instructions);
	const { successors } = buildBlockGraph(instructions, blocks);
	const blockLiveOut = computeBlockLiveOut(
		instructions,
		blocks,
		successors,
		maxRegister,
		resolveClosureUpvalues,
	);
	const result: Uint8Array[] = new Array(instructionIndices.length);
	const captureBeforeTransfer = position === 'out';
	let candidateIndex = instructionIndices.length - 1;
	for (let blockIndex = blocks.length - 1; blockIndex >= 0; blockIndex -= 1) {
		const block = blocks[blockIndex];
		const live = blockLiveOut[blockIndex].slice();
		for (let index = block.end - 1; index >= block.start; index -= 1) {
			const capture = candidateIndex >= 0 && instructionIndices[candidateIndex] === index;
			if (captureBeforeTransfer) visit?.(index, live);
			if (capture && captureBeforeTransfer) {
				result[candidateIndex] = live.slice();
			}
			const instruction = instructions[index];
			visitInstructionDefs(instruction, maxRegister, live, clearLiveRegister);
			visitInstructionUses(
				instruction,
				maxRegister,
				resolveClosureUpvalues,
				live,
				markLiveRegister,
			);
			if (!captureBeforeTransfer) visit?.(index, live);
			if (capture) {
				if (!captureBeforeTransfer) {
					result[candidateIndex] = live.slice();
				}
				candidateIndex -= 1;
			}
		}
	}
	return result;
}
