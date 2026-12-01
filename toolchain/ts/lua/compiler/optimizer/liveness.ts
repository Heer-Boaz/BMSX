import { ValueOperation, NumericOperation, MemoryOperation, TableOperation, ReturnSource, CallOperation, decodeValueCount } from '../ir_opcode';
import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
import { nextSetBit } from '../../../../../machine/ts/common/bitset';
import { buildBasicBlocks, buildBlockGraph, type Block, type BlockGraph } from '../control_flow';
import type { ProgramCapture } from '../program';
import type { Instruction } from './index';
import { isRegisterOperand } from './instructions';

const RK_B = 1;
const RK_C = 2;

type RegisterVisitor<T> = (state: T, register: number) => void;

export type ClosureCaptureResolver = (protoIndex: number) => ReadonlyArray<ProgramCapture>;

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

export function visitInstructionUses<T>(
	instruction: Instruction,
	maxRegister: number,
	resolveClosureCaptures: ClosureCaptureResolver,
	state: T,
	visitor: RegisterVisitor<T>,
): void {
	switch (instruction.op) {
		case OpCode.JREG:
			visitRegister(state, visitor, instruction.a);
			break;
		case OpCode.MOV:
		case NumericOperation.Negate: case ValueOperation.FromPayload: case OpCode.FNEG: case OpCode.ITOF: case OpCode.FTOI: case OpCode.UTOF: case OpCode.FTOU:


		case NumericOperation.BitwiseNot: case OpCode.BNOT:
			visitRegister(state, visitor, instruction.b);
			break;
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
		case OpCode.MUL: case OpCode.UDIV: case OpCode.UMOD: case OpCode.MULHU:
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
		case OpCode.MUL: case OpCode.UDIV: case OpCode.UMOD: case OpCode.MULHU:
		case ValueOperation.FromWords:
		case OpCode.FADD: case OpCode.FSUB: case OpCode.FMUL: case OpCode.FDIV:
		case OpCode.MOD:
		case OpCode.FLOORDIV:

		case NumericOperation.BitwiseAnd: case OpCode.BAND:
		case NumericOperation.BitwiseOr: case OpCode.BOR:
		case NumericOperation.BitwiseXor: case OpCode.BXOR:
		case NumericOperation.ShiftLeft: case OpCode.SHL:
		case NumericOperation.ShiftRight: case OpCode.SHR:
		case NumericOperation.Negate: case ValueOperation.FromPayload: case OpCode.FNEG: case OpCode.ITOF: case OpCode.FTOI: case OpCode.UTOF: case OpCode.FTOU:


		case NumericOperation.BitwiseNot: case OpCode.BNOT:
		case OpCode.JAL:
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
	resolveClosureCaptures: ClosureCaptureResolver,
): number[] {
	const uses: number[] = [];
	visitInstructionUses(instruction, maxRegister, resolveClosureCaptures, uses, appendRegister);
	return uses;
}

export function collectInstructionDefs(instruction: Instruction, maxRegister: number): number[] {
	const defs: number[] = [];
	visitInstructionDefs(instruction, maxRegister, defs, appendRegister);
	return defs;
}

type BlockUseState = {
	use: Uint32Array;
	def: Uint32Array;
};

function markBlockUse(state: BlockUseState, register: number): void {
	const group = register >>> 5, bit = 1 << (register & 31);
	if ((state.def[group] & bit) === 0) {
		state.use[group] |= bit;
	}
}

function markBlockDef(state: BlockUseState, register: number): void {
	state.def[register >>> 5] |= 1 << (register & 31);
}

function expandRegisterBits(bits: Uint32Array, registerCount: number): Uint8Array {
	const registers = new Uint8Array(registerCount);
	for (let register = nextSetBit(bits, 0, registerCount); register < registerCount;
		register = nextSetBit(bits, register + 1, registerCount)) registers[register] = 1;
	return registers;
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
	{ predecessors, successors }: BlockGraph,
	maxRegister: number,
	resolveClosureCaptures: ClosureCaptureResolver,
): Uint8Array[] {
	if (blocks.length === 0) {
		return [];
	}
	const registerCount = maxRegister + 1;
	const wordCount = (registerCount + 31) >>> 5;
	const blockUse: Uint32Array[] = new Array(blocks.length);
	const blockDef: Uint32Array[] = new Array(blocks.length);
	const liveIn: Uint32Array[] = new Array(blocks.length);

	for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
		blockUse[blockIndex] = new Uint32Array(wordCount);
		blockDef[blockIndex] = new Uint32Array(wordCount);
		liveIn[blockIndex] = new Uint32Array(wordCount);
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
				resolveClosureCaptures,
				blockState,
				markBlockUse,
			);
			visitInstructionDefs(instructions[index], maxRegister, blockState, markBlockDef);
		}
	}

	// Each bit is one register. A changed input can affect only predecessors;
	// neither unrelated blocks nor individual register bytes need rescanning.
	const pending = blocks.map((_block, index) => index);
	const queued = new Uint8Array(blocks.length).fill(1);
	while (pending.length !== 0) {
		const blockIndex = pending.pop()!;
		queued[blockIndex] = 0;
		const use = blockUse[blockIndex], def = blockDef[blockIndex], inSet = liveIn[blockIndex];
		const nextBlocks = successors[blockIndex];
		let changed = false;
		for (let group = 0; group < wordCount; ++group) {
			let out = 0;
			for (const successor of nextBlocks) out |= liveIn[successor][group];
			const next = (use[group] | (out & ~def[group])) >>> 0;
			if (inSet[group] !== next) { inSet[group] = next; changed = true; }
		}
		if (changed) for (const predecessor of predecessors[blockIndex]) {
			if (!queued[predecessor]) { queued[predecessor] = 1; pending.push(predecessor); }
		}
	}
	const liveOut: Uint8Array[] = new Array(blocks.length);
	const out = new Uint32Array(wordCount);
	for (let blockIndex = 0; blockIndex < blocks.length; ++blockIndex) {
		out.fill(0);
		for (const successor of successors[blockIndex]) {
			const incoming = liveIn[successor];
			for (let group = 0; group < wordCount; ++group) out[group] |= incoming[group];
		}
		liveOut[blockIndex] = expandRegisterBits(out, registerCount);
	}
	return liveOut;
}

/** The optional visitor borrows each live set in descending instruction order. */
export function computeInstructionLivenessAt(
	instructions: readonly Instruction[],
	maxRegister: number,
	instructionIndices: ReadonlyArray<number>,
	resolveClosureCaptures: ClosureCaptureResolver,
	position: 'in' | 'out',
	visit?: (instructionIndex: number, live: Uint8Array) => void,
): Uint8Array[] {
	if (instructionIndices.length === 0 && visit === undefined) {
		return [];
	}
	const blocks = buildBasicBlocks(instructions);
	const graph = buildBlockGraph(instructions, blocks);
	const blockLiveOut = computeBlockLiveOut(
		instructions,
		blocks,
		graph,
		maxRegister,
		resolveClosureCaptures,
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
				resolveClosureCaptures,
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
