import { OpCode, decodeValueCount, varargResultCount } from '../../../../../machine/ts/spec/blua32/opcode';
import { nextSetBit } from '../../../../../machine/ts/common/bitset';
import { buildBasicBlocks, buildBlockGraph, type Block, type BlockGraph } from '../control_flow';
import type { UpvalueLocation } from '../../../../../machine/ts/spec/blua32/image_format';
import { JUMP_COPY_DEFINES, type Instruction } from './index';
import { isRegisterOperand } from './instructions';

const RK_B = 1;
const RK_C = 2;

type RegisterVisitor<T> = (state: T, register: number) => void;

export type ClosureUpvalueResolver = (protoIndex: number) => ReadonlyArray<UpvalueLocation>;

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
	resolveClosureUpvalues: ClosureUpvalueResolver,
	state: T,
	visitor: RegisterVisitor<T>,
): void {
	if (instruction.op !== OpCode.CLOSURE) {
		return;
	}
	const upvalues = resolveClosureUpvalues(instruction.b);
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
		case OpCode.MOV:
		case OpCode.ABS:
		case OpCode.FLOOR:
		case OpCode.CEIL:
		case OpCode.ROUND:
		case OpCode.UNM:
		case OpCode.NOT:
		case OpCode.LEN:
		case OpCode.BNOT:
			visitRegister(state, visitor, instruction.b);
			break;

		// SETUP of a constant reads no register.
		case OpCode.SETUP:
			if ((instruction.rkMask & 2) === 0) visitRegister(state, visitor, instruction.a);
			break;
		// The copying form tests B; A is read when it keeps its value on the fall-through.
		case OpCode.JMPIF:
		case OpCode.JMPIFNOT:
			if (instruction.c !== JUMP_COPY_DEFINES) visitRegister(state, visitor, instruction.a);
			if (instruction.c !== 0) visitRegister(state, visitor, instruction.b);
			break;
		case OpCode.SETGL:
		case OpCode.ERRNNIL:
		case OpCode.MTC0:
			visitRegister(state, visitor, instruction.a);
			break;
		case OpCode.LOADKR:
		case OpCode.LOAD_MEM_D:
			visitRegister(state, visitor, instruction.b);
			break;
		case OpCode.STORE_MEM_D:
			visitRegister(state, visitor, instruction.a);
			visitRegister(state, visitor, instruction.b);
			break;
		case OpCode.GETI:
		case OpCode.GETFIELD:
		case OpCode.SELF:
			visitRegister(state, visitor, instruction.b);
			break;
		case OpCode.GETT:
			visitRegister(state, visitor, instruction.b);
			if (isRegisterOperand(instruction, RK_C, instruction.c)) {
				visitRegister(state, visitor, instruction.c);
			}
			break;
		case OpCode.SETI:
		case OpCode.SETFIELD:
			visitRegister(state, visitor, instruction.a);
			if (isRegisterOperand(instruction, RK_C, instruction.c)) {
				visitRegister(state, visitor, instruction.c);
			}
			break;
		case OpCode.SETT:
			visitRegister(state, visitor, instruction.a);
			if (isRegisterOperand(instruction, RK_B, instruction.b)) {
				visitRegister(state, visitor, instruction.b);
			}
			if (isRegisterOperand(instruction, RK_C, instruction.c)) {
				visitRegister(state, visitor, instruction.c);
			}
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
		case OpCode.CONCAT:
		case OpCode.EQ:
		case OpCode.LT:
		case OpCode.LE:
			if (isRegisterOperand(instruction, RK_B, instruction.b)) {
				visitRegister(state, visitor, instruction.b);
			}
			if (isRegisterOperand(instruction, RK_C, instruction.c)) {
				visitRegister(state, visitor, instruction.c);
			}
			break;
		case OpCode.CONCATN:
			visitRegisterRange(state, visitor, instruction.b, instruction.c);
			break;
		case OpCode.TBC:
			visitRegister(state, visitor, instruction.a);
			break;
		case OpCode.FORLOOP:
		case OpCode.FORPREP:
			visitRegisterRange(state, visitor, instruction.a, 3);
			break;
		// A generic for's iterator, state and closing value lie below its control A.
		case OpCode.ISNEXT:
		case OpCode.ITERN:
			visitRegisterRange(state, visitor, instruction.a - 3, 4);
			break;
		case OpCode.ITERL:
			visitRegister(state, visitor, instruction.a);
			break;
		case OpCode.CLOSURE:
			visitInstructionOpenUpvalueRegisters(
				instruction,
				resolveClosureUpvalues,
				state,
				visitor,
			);
			break;
		case OpCode.STORE_MEM_WORDS:
			visitRegisterRange(state, visitor, instruction.a, instruction.c);
			visitRegister(state, visitor, instruction.b);
			break;
		case OpCode.CALL: case OpCode.CALLT: {
			const count = decodeValueCount(instruction.b, maxRegister - instruction.a);
			visitRegisterRange(state, visitor, instruction.a, count + 1);
			break;
		}
		case OpCode.SETLIST:
			visitRegisterRange(state, visitor, instruction.a, maxRegister - instruction.a + 1);
			break;
		case OpCode.RET: {
			const count = decodeValueCount(instruction.b, maxRegister - instruction.a + 1);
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
		case OpCode.JMPIF:
		case OpCode.JMPIFNOT:
			if (instruction.c !== 0) visitRegister(state, visitor, instruction.a);
			break;
		case OpCode.MOV:

		case OpCode.KBOOL:
		case OpCode.KSMI:
		case OpCode.FORLOOP:
		case OpCode.LOADK:
		case OpCode.LOADKR:

		case OpCode.GETGL:
		case OpCode.GETI:
		case OpCode.GETFIELD:
		case OpCode.GETT:
		case OpCode.NEWT:
		case OpCode.TDUP:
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
		case OpCode.CONCAT:
		case OpCode.CONCATN:
		case OpCode.ABS:
		case OpCode.FLOOR:
		case OpCode.CEIL:
		case OpCode.ROUND:
		case OpCode.UNM:
		case OpCode.NOT:
		case OpCode.LEN:
		case OpCode.BNOT:
		case OpCode.CLOSURE:
		case OpCode.GETUP:
		case OpCode.LOAD_MEM_D:
		case OpCode.MFC0:
			visitRegister(state, visitor, instruction.a);
			break;
		case OpCode.SELF:
			visitRegisterRange(state, visitor, instruction.a, 2);
			break;
		case OpCode.ISNEXT:
			visitRegisterRange(state, visitor, instruction.a - 1, 2);
			break;
		// A traversal position advances; any other iterator is CALL A,3,C.
		case OpCode.ITERN:
			visitRegisterRange(state, visitor, instruction.a - 1, maxRegister - instruction.a + 2);
			break;
		case OpCode.FORPREP:
			visitRegisterRange(state, visitor, instruction.a, 3);
			break;
		case OpCode.LOADNIL:
			visitRegisterRange(state, visitor, instruction.a, instruction.b);
			break;
		case OpCode.VARARG: {
			const count = varargResultCount(instruction.b, maxRegister - instruction.a + 1);
			visitRegisterRange(state, visitor, instruction.a, count);
			break;
		}
		case OpCode.CALL: case OpCode.CALLT: {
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
	base: number;
	use: Uint32Array;
	def: Uint32Array;
};

function markBlockUse(state: BlockUseState, register: number): void {
	const group = state.base + (register >>> 5), bit = 1 << (register & 31);
	if ((state.def[group] & bit) === 0) {
		state.use[group] |= bit;
	}
}

function markBlockDef(state: BlockUseState, register: number): void {
	state.def[state.base + (register >>> 5)] |= 1 << (register & 31);
}

function markRegisterBit(bits: Uint32Array, register: number): void {
	bits[register >>> 5] |= 1 << (register & 31);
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
	instructions: Instruction[],
	blocks: Block[],
	{ predecessors, successors }: BlockGraph,
	maxRegister: number,
	resolveClosureUpvalues: ClosureUpvalueResolver,
): Uint32Array {
	const wordCount = (maxRegister + 32) >>> 5;
	const size = wordCount * blocks.length;
	const use = new Uint32Array(size);
	const def = new Uint32Array(size);
	const liveIn = new Uint32Array(size);
	const blockState: BlockUseState = { use, def, base: 0 };
	for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
		const block = blocks[blockIndex];
		blockState.base = blockIndex * wordCount;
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

	// Each bit is one register. A changed input can affect only predecessors;
	// neither unrelated blocks nor individual register bytes need rescanning.
	const pending = blocks.map((_block, index) => index);
	const queued = new Uint8Array(blocks.length).fill(1);
	while (pending.length !== 0) {
		const blockIndex = pending.pop()!;
		queued[blockIndex] = 0;
		const base = blockIndex * wordCount;
		const nextBlocks = successors[blockIndex];
		let changed = false;
		for (let group = 0; group < wordCount; ++group) {
			let out = 0;
			for (const successor of nextBlocks) out |= liveIn[successor * wordCount + group];
			const at = base + group;
			const next = (use[at] | (out & ~def[at])) >>> 0;
			if (liveIn[at] !== next) { liveIn[at] = next; changed = true; }
		}
		if (changed) for (const predecessor of predecessors[blockIndex]) {
			if (!queued[predecessor]) { queued[predecessor] = 1; pending.push(predecessor); }
		}
	}
	// The fixed point no longer needs use. Reuse its packed rows for live-out.
	const liveOut = use;
	liveOut.fill(0);
	for (let block = 0; block < blocks.length; ++block) {
		for (const successor of successors[block]) {
			for (let group = 0; group < wordCount; ++group) {
				liveOut[block * wordCount + group] |= liveIn[successor * wordCount + group];
			}
		}
	}
	return liveOut;
}

export function loadBlockLiveOut(bits: Uint32Array, block: number, live: Uint8Array): void {
	live.fill(0);
	const first = block * ((live.length + 31) >>> 5) * 32;
	const end = first + live.length;
	for (let bit = nextSetBit(bits, first, end); bit < end; bit = nextSetBit(bits, bit + 1, end)) {
		live[bit - first] = 1;
	}
}

export function computeBlockOpenUpvaluesIn(
	instructions: Instruction[],
	blocks: Block[],
	{ predecessors, successors }: BlockGraph,
	maxRegister: number,
	resolveClosureUpvalues: ClosureUpvalueResolver,
): Uint8Array[] {
	if (blocks.length === 0) {
		return [];
	}
	const registerCount = maxRegister + 1;
	const wordCount = (registerCount + 31) >>> 5;
	const blockOpens: Uint32Array[] = new Array(blocks.length);
	const openIn: Uint32Array[] = new Array(blocks.length);
	const openOut: Uint32Array[] = new Array(blocks.length);
	const limits = new Uint32Array(blocks.length);
	for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
		const opens = new Uint32Array(wordCount);
		blockOpens[blockIndex] = opens;
		openIn[blockIndex] = new Uint32Array(wordCount);
		openOut[blockIndex] = new Uint32Array(wordCount);
		const block = blocks[blockIndex];
		const exit = instructions[block.end - 1];
		limits[blockIndex] = exit.op === OpCode.UCLO ? Math.min(registerCount, exit.a) : registerCount;
		for (let index = block.start; index < block.end; index += 1) {
			visitInstructionOpenUpvalueRegisters(
				instructions[index],
				resolveClosureUpvalues,
				opens,
				markRegisterBit,
			);
		}
	}

	const pending = blocks.map((_block, index) => blocks.length - index - 1);
	const queued = new Uint8Array(blocks.length).fill(1);
	while (pending.length !== 0) {
		const blockIndex = pending.pop()!;
		queued[blockIndex] = 0;
		const previousBlocks = predecessors[blockIndex];
		const inSet = openIn[blockIndex], outSet = openOut[blockIndex], opens = blockOpens[blockIndex];
		const limit = limits[blockIndex];
		let changed = false;
		for (let group = 0; group < wordCount; ++group) {
			let incoming = 0;
			for (const predecessor of previousBlocks) incoming |= openOut[predecessor][group];
			inSet[group] = incoming;
			const remaining = limit - group * 32;
			const mask = remaining >= 32 ? -1 : remaining <= 0 ? 0 : (1 << remaining) - 1;
			const outgoing = ((incoming | opens[group]) & mask) >>> 0;
			if (outSet[group] !== outgoing) { outSet[group] = outgoing; changed = true; }
		}
		if (changed) for (const successor of successors[blockIndex]) {
			if (!queued[successor]) { queued[successor] = 1; pending.push(successor); }
		}
	}
	return openIn.map(bits => expandRegisterBits(bits, registerCount));
}

export type BlockLiveness = { blocks: Block[]; liveOut: Uint32Array };

export function computeBlockLiveness(
	instructions: Instruction[],
	maxRegister: number,
	resolveClosure: ClosureUpvalueResolver,
	blocks = buildBasicBlocks(instructions),
	graph = buildBlockGraph(instructions, blocks),
): BlockLiveness {
	return { blocks, liveOut: computeBlockLiveOut(instructions, blocks, graph, maxRegister, resolveClosure) };
}

/** The optional visitor borrows each live set in descending instruction order. */
export function computeInstructionLivenessAt(
	instructions: Instruction[],
	maxRegister: number,
	instructionIndices: ReadonlyArray<number>,
	resolveClosureUpvalues: ClosureUpvalueResolver,
	position: 'in' | 'out',
	liveness?: BlockLiveness,
	visit?: (instructionIndex: number, live: Uint8Array) => void,
): Uint8Array[] {
	if (instructionIndices.length === 0 && visit === undefined) {
		return [];
	}
	const { blocks, liveOut } = liveness ?? computeBlockLiveness(instructions, maxRegister, resolveClosureUpvalues);
	const live = new Uint8Array(maxRegister + 1);
	const result: Uint8Array[] = new Array(instructionIndices.length);
	const captureBeforeTransfer = position === 'out';
	let candidateIndex = instructionIndices.length - 1;
	for (let blockIndex = blocks.length - 1; blockIndex >= 0; blockIndex -= 1) {
		const block = blocks[blockIndex];
		loadBlockLiveOut(liveOut, blockIndex, live);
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
