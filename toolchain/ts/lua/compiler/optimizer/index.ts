import { OpCode, ValueMoveKind, decodeValueCount } from '../../../../../machine/ts/spec/blua32/opcode';
import type { SourceRange } from '../../source_range';
import type {
	InlineCallSite,
	LocalSlotDebug,
	ProgramConstant,
	ProgramReferenceValue,
	ProgramTableTemplate,
	Proto,
	UpvalueDesc,
} from '../program';
import { inlineCallChainContainsFunction, ROOT_INLINE_CALL_SITES } from '../inline_debug';
import { MAX_FUNCTION_SLOTS } from '../../../../../machine/ts/spec/blua32/instruction_format';
import { buildBasicBlocks, buildBlockGraph, getJumpTarget, isJump, isSkipInstruction, remapInstructions, type Block, type BlockGraph } from '../control_flow';
import {
	cloneDuplicatedInstruction,
	cloneInstruction,
	computeMaxRegister,
	duplicateStatementRange,
} from './instructions';
import { applyGlobalOptimizations } from './ssa';
import {
	computeBlockOpenUpvaluesIn,
	computeBlockLiveness,
	computeInstructionLivenessAt,
	visitInstructionOpenUpvalueRegisters,
} from './liveness';

export type InstructionFormat = 'ABC' | 'ABx' | 'AsBx';

export type Instruction = {
	op: OpCode;
	a: number;
	b: number;
	c: number;
	disp?: number;
	format: InstructionFormat;
	rkMask: number;
	target: number | null;
	callProtoIndex?: number | null;
	closureAddressRegister?: boolean;
	symbolicReloc?:
		| { kind: 'module_init'; symbol: string }
		// A function value or a ROM table, not a CLOSURE: the linker writes it into the constant pool.
		| ProgramReferenceValue;
	statementRange?: SourceRange;
	inlineCallSites?: ReadonlyArray<InlineCallSite>;
};

export type OptimizationLevel = 0 | 1 | 2 | 3;

type OptimizationProtoMeta = Pick<Proto, 'numParams' | 'isVararg' | 'maxStack' | 'upvalueDescs'>;

export type OptimizationContext = {
	currentFunctionId: string;
	constPool: ReadonlyArray<ProgramConstant>;
	tableTemplates: ReadonlyArray<ProgramTableTemplate>;
	constIndex: (value: ProgramConstant) => number;
	getClosureUpvalues: (protoIndex: number) => ReadonlyArray<UpvalueDesc>;
	getProtoMeta: (protoIndex: number) => OptimizationProtoMeta;
	getProtoInstructionSet: (protoIndex: number) => InstructionSet | null;
	getProtoFunctionId: (protoIndex: number) => string;
	getProtoLocalSlots: (protoIndex: number) => ReadonlyArray<LocalSlotDebug>;
	relocatedConstIndices: ReadonlySet<number>;
	closureWrittenRegisters: ReadonlySet<number>;
};

export type InstructionSet = {
	instructions: Instruction[];
	ranges: Array<SourceRange | null>;
	inlineLocalSlots?: LocalSlotDebug[];
	virtualFrame?: {
		maxStack: number;
		localSlots: ReadonlyArray<LocalSlotDebug>;
	};
};

const markOpenUpvalueRegister = (openUpvalues: Uint8Array | undefined, register: number): void => {
	openUpvalues[register] = 1;
};

const removeNoOps = (set: InstructionSet): InstructionSet => {
	const { instructions, ranges } = set;
	const count = instructions.length;
	let removed = 0;
	const pinned = new Array<boolean>(count).fill(false);
	for (let i = 0; i + 1 < count; i += 1) {
		if (isSkipInstruction(instructions[i])) {
			pinned[i + 1] = true;
		}
	}
	const keep = new Array<boolean>(count).fill(true);
	for (let i = 0; i < count; i += 1) {
		if (pinned[i]) {
			continue;
		}
		const instruction = instructions[i];
		if (instruction.op === OpCode.MOV && instruction.c === ValueMoveKind.Copy && instruction.a === instruction.b) {
			keep[i] = false;
			removed += 1;
			continue;
		}
		if (instruction.op === OpCode.JMP && instruction.a === 0 && getJumpTarget(instruction) === i + 1) {
			keep[i] = false;
			removed += 1;
		}
	}
	if (removed === 0) {
		return set;
	}
	return remapInstructions(instructions, ranges, keep, true);
};

const resolveJumpTarget = (target: number, instructions: Instruction[]): number => {
	let current = target;
	const visited = new Set<number>();
	while (current >= 0 && current < instructions.length) {
		if (visited.has(current)) {
			break;
		}
		visited.add(current);
		const instruction = instructions[current];
		if (instruction.op !== OpCode.JMP || instruction.a !== 0) {
			break;
		}
		const nextTarget = getJumpTarget(instruction);
		if (nextTarget === current) {
			break;
		}
		current = nextTarget;
	}
	return current;
};
const threadJumps = (set: InstructionSet): InstructionSet => {
	const { instructions } = set;
	for (let i = 0; i < instructions.length; i += 1) {
		const instruction = instructions[i];
		if (!isJump(instruction)) {
			continue;
		}
		const target = getJumpTarget(instruction);
		if (target >= instructions.length) {
			continue;
		}
		const resolved = resolveJumpTarget(target, instructions);
		if (resolved !== target) {
			instruction.target = resolved;
		}
	}
	return set;
};

const pushWorklistCandidate = (worklist: number[], target: number, instructionCount: number): void => {
	if (target < instructionCount) {
		worklist.push(target);
	}
};

const removeUnreachable = (set: InstructionSet): InstructionSet => {
	const { instructions, ranges } = set;
	const count = instructions.length;
	if (count === 0) {
		return set;
	}
	const reachable = new Array<boolean>(count).fill(false);
	const worklist: number[] = [0];
	while (worklist.length > 0) {
		const index = worklist.pop()!;
		if (index < 0 || index >= count || reachable[index]) {
			continue;
		}
		reachable[index] = true;
		const instruction = instructions[index];
		switch (instruction.op) {
			case OpCode.RET:
			case OpCode.RFE:
				break;
			case OpCode.JMP:
			case OpCode.ISNEXT: {
				pushWorklistCandidate(worklist, getJumpTarget(instruction), count);
				break;
			}
			case OpCode.FORPREP:
			case OpCode.FORLOOP:
			case OpCode.ITERL:
			case OpCode.JMPIF:
			case OpCode.JMPIFNOT: {
				pushWorklistCandidate(worklist, getJumpTarget(instruction), count);
				pushWorklistCandidate(worklist, index + 1, count);
				break;
			}
			case OpCode.EQ:
			case OpCode.LT:
			case OpCode.LE: {
				if (index + 1 < count) {
					worklist.push(index + 1);
				}
				if (index + 2 < count) {
					worklist.push(index + 2);
				}
				break;
			}
			default:
				if (index + 1 < count) {
					worklist.push(index + 1);
				}
				break;
		}
	}
	let removed = 0;
	const keep = new Array<boolean>(count);
	for (let i = 0; i < count; i += 1) {
		keep[i] = reachable[i];
		if (!reachable[i]) {
			removed += 1;
		}
	}
	if (removed === 0) {
		return set;
	}
	return remapInstructions(instructions, ranges, keep, false);
};

const clearRegisterRange = <T>(values: Map<number, T>, start: number, countValue: number | null): void => {
	if (countValue === null) {
		for (const reg of Array.from(values.keys())) {
			if (reg >= start) {
				values.delete(reg);
			}
		}
		return;
	}
	for (let offset = 0; offset < countValue; offset += 1) {
		values.delete(start + offset);
	}
};

const cleanupControlFlow = (set: InstructionSet): InstructionSet => {
	let current = removeNoOps(set);
	current = threadJumps(current);
	current = removeUnreachable(current);
	return removeNoOps(current);
};

type InlineCallee = {
	functionId: string;
	localSlots: ReadonlyArray<LocalSlotDebug>;
	meta: OptimizationProtoMeta;
	set: InstructionSet;
};

const MAX_INLINE_CALLEE_INSTRUCTIONS = 48;
const MAX_INLINE_LOOP_CALLEE_INSTRUCTIONS = 96;
const MAX_INLINE_GROWTH = 256;
const MAX_INLINE_CALLS_PER_FUNCTION = 64;

const computeInlineLoopDepth = (instructions: Instruction[]): Uint16Array => {
	const depthDeltas = new Int32Array(instructions.length + 1);
	for (let index = 0; index < instructions.length; index += 1) {
		const instruction = instructions[index];
		if (!isJump(instruction)) {
			continue;
		}
		const target = getJumpTarget(instruction);
		if (target > index) {
			continue;
		}
		depthDeltas[target] += 1;
		depthDeltas[index + 1] -= 1;
	}
	const loopDepth = new Uint16Array(instructions.length);
	let depth = 0;
	for (let index = 0; index < instructions.length; index += 1) {
		depth += depthDeltas[index];
		loopDepth[index] = depth;
	}
	return loopDepth;
};

const hasDynamicTopUsage = (instructions: Instruction[]): boolean => {
	for (let i = 0; i < instructions.length; i += 1) {
		const instruction = instructions[i];
		if (instruction.op === OpCode.CALL && (instruction.b === 0 || instruction.c === 0)) {
			return true;
		}
		if (instruction.op === OpCode.RET && instruction.b === 0) {
			return true;
		}
	}
	return false;
};

const equalClosureMaps = (left: Map<number, number>, right: Map<number, number>): boolean => {
	if (left.size !== right.size) {
		return false;
	}
	for (const [reg, protoIndex] of left) {
		if (right.get(reg) !== protoIndex) {
			return false;
		}
	}
	return true;
};

const mergeInitializedClosurePredecessors = (
	predecessors: ReadonlyArray<number>,
	outMaps: ReadonlyArray<Map<number, number>>,
	outInitialized: Uint8Array,
): Map<number, number> | null => {
	let firstPredecessor = -1;
	for (let index = 0; index < predecessors.length; index += 1) {
		const predecessor = predecessors[index];
		if (outInitialized[predecessor] !== 0) {
			firstPredecessor = predecessor;
			break;
		}
	}
	if (firstPredecessor < 0) {
		return null;
	}
	const result = new Map<number, number>();
	for (const [reg, protoIndex] of outMaps[firstPredecessor]) {
		let same = true;
		for (let index = 0; index < predecessors.length; index += 1) {
			const predecessor = predecessors[index];
			if (predecessor !== firstPredecessor
				&& outInitialized[predecessor] !== 0
				&& outMaps[predecessor].get(reg) !== protoIndex) {
				same = false;
				break;
			}
		}
		if (same) {
			result.set(reg, protoIndex);
		}
	}
	return result;
};

const applyClosureTransferForInlining = (
	closures: Map<number, number>,
	instruction: Instruction,
	context: OptimizationContext,
): void => {
	const { closureWrittenRegisters, getClosureUpvalues } = context;
	switch (instruction.op) {
		case OpCode.JMP:
			if (instruction.a !== 0) {
				for (const [register, proto] of closures) {
					for (const capture of getClosureUpvalues(proto)) {
						if (capture.inStack && capture.index >= instruction.a - 1) {
							// The closure still exists, but its cell no longer aliases a frame register.
							closures.delete(register);
							break;
						}
					}
				}
			}
			return;
		case OpCode.MOV: {
			if (instruction.c !== ValueMoveKind.Copy || closureWrittenRegisters.has(instruction.a)
				|| closureWrittenRegisters.has(instruction.b)) {
				closures.delete(instruction.a);
				return;
			}
			const source = closures.get(instruction.b);
			if (source !== undefined) {
				closures.set(instruction.a, source);
			} else {
				closures.delete(instruction.a);
			}
			return;
		}
		case OpCode.CLOSURE:
			if (instruction.closureAddressRegister) {
				closures.delete(instruction.a);
				return;
			}
			if (closureWrittenRegisters.has(instruction.a)) {
				closures.delete(instruction.a);
			} else {
				closures.set(instruction.a, instruction.b);
			}
			return;
		case OpCode.LOADNIL:
			clearRegisterRange(closures, instruction.a, instruction.b);
			return;
		case OpCode.VARARG: {
			const countValue = instruction.b === 0 ? null : decodeValueCount(instruction.b, 0);
			clearRegisterRange(closures, instruction.a, countValue);
			return;
		}
		// ITERN advances a traversal position below A or is CALL A,3,C.
		case OpCode.CALL:
		case OpCode.ITERN: {
			clearRegisterRange(closures, instruction.op === OpCode.ITERN ? instruction.a - 1 : instruction.a, null);
			for (const register of closureWrittenRegisters) {
				closures.delete(register);
			}
			return;
		}
		case OpCode.ISNEXT:
			closures.delete(instruction.a - 1);
			closures.delete(instruction.a);
			return;
		case OpCode.LOADK:

		case OpCode.KBOOL:
		case OpCode.KSMI:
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
		case OpCode.UNM:
		case OpCode.NOT:
		case OpCode.LEN:
		case OpCode.BNOT:
		case OpCode.GETUP:
		case OpCode.LOAD_MEM_D:
		case OpCode.MFC0:
			closures.delete(instruction.a);
			return;
		case OpCode.SELF:
			closures.delete(instruction.a);
			closures.delete(instruction.a + 1);
			return;
		default:
			return;
	}
};

const computeClosureInForInlining = (
	instructions: Instruction[],
	context: OptimizationContext,
	blocks: Block[],
	graph: BlockGraph,
): Array<Map<number, number>> => {
	const { predecessors } = graph;
	const blockCount = blocks.length;
	const inMaps: Array<Map<number, number>> = new Array(blockCount);
	const outMaps: Array<Map<number, number>> = new Array(blockCount);
	const outInitialized = new Uint8Array(blockCount);
	for (let i = 0; i < blockCount; i += 1) {
		inMaps[i] = new Map<number, number>();
		outMaps[i] = new Map<number, number>();
	}
	let changed = true;
	while (changed) {
		changed = false;
		for (let blockIndex = 0; blockIndex < blockCount; blockIndex += 1) {
			const preds = predecessors[blockIndex];
			let nextIn: Map<number, number>;
			if (blockIndex === 0 || preds.length === 0) {
				nextIn = new Map<number, number>();
			} else {
				const merged = mergeInitializedClosurePredecessors(preds, outMaps, outInitialized);
				if (merged === null) {
					continue;
				}
				nextIn = merged;
			}
			if (!equalClosureMaps(nextIn, inMaps[blockIndex])) {
				inMaps[blockIndex] = nextIn;
				changed = true;
			}
			const closures = new Map(inMaps[blockIndex]);
			const block = blocks[blockIndex];
			for (let i = block.start; i < block.end; i += 1) {
				applyClosureTransferForInlining(closures, instructions[i], context);
			}
			if (outInitialized[blockIndex] === 0 || !equalClosureMaps(closures, outMaps[blockIndex])) {
				outMaps[blockIndex] = closures;
				outInitialized[blockIndex] = 1;
				changed = true;
			}
		}
	}
	return inMaps;
};

const inlineFrameFitsCaller = (
	call: Instruction,
	callee: InlineCallee,
	liveOut: Uint8Array,
	openUpvalues: Uint8Array | undefined,
): boolean => {
	const frameEnd = call.a + 1 + callee.meta.maxStack;
	if (frameEnd > MAX_FUNCTION_SLOTS) {
		return false;
	}
	for (let register = call.a + decodeValueCount(call.c, 0); register < frameEnd && register < liveOut.length; register += 1) {
		if (liveOut[register] !== 0 || (openUpvalues !== undefined && openUpvalues[register] !== 0)) {
			return false;
		}
	}
	for (let index = 0; index < callee.meta.upvalueDescs.length; index += 1) {
		const upvalue = callee.meta.upvalueDescs[index];
		if (upvalue.inStack && upvalue.index >= call.a && upvalue.index < frameEnd) {
			return false;
		}
	}
	return true;
};

const buildInlineExpansion = (
	callInstruction: Instruction,
	callRange: SourceRange,
	callee: InlineCallee,
): InstructionSet | null => {
	const argCount = decodeValueCount(callInstruction.b, 0);
	const resultCount = decodeValueCount(callInstruction.c, 0);
	const callBase = callInstruction.a;
	const { instructions, ranges } = callee.set;
	const calleeCount = instructions.length;
	const calleeEntryRange = ranges[0];
	// The callee frame starts at the first argument, so its parameters are
	// the argument registers themselves.
	const mapRegister = (register: number): number => callBase + 1 + register;
	const remapRkOperand = (operand: number): number => (operand >= 0 ? mapRegister(operand) : operand);
	const generatedInstructions: Instruction[] = [];
	const generatedRanges: Array<SourceRange | null> = [];
	const oldToNewStart = new Array<number>(calleeCount);
	const pendingCalleeJumps: Array<{ localIndex: number; target: number }> = [];
	const pendingExitJumps: number[] = [];
	const statementRanges = new Map<SourceRange, SourceRange>();
	const callerInlineCallSites = callInstruction.inlineCallSites ?? ROOT_INLINE_CALL_SITES;
	const inlineCallSite: InlineCallSite = {
		calleeFunctionId: callee.functionId,
		callRange,
	};
	const inlinePrefix: ReadonlyArray<InlineCallSite> = [...callerInlineCallSites, inlineCallSite];
	let mappedInlineCallSites: Map<ReadonlyArray<InlineCallSite>, ReadonlyArray<InlineCallSite>> | undefined;
	const mapInlineCallSites = (
		inner: ReadonlyArray<InlineCallSite> | undefined,
	): ReadonlyArray<InlineCallSite> => {
		if (inner === undefined || inner.length === 0) {
			return inlinePrefix;
		}
		const existing = mappedInlineCallSites?.get(inner);
		if (existing !== undefined) {
			return existing;
		}
		const mapped = [...inlinePrefix, ...inner];
		if (mappedInlineCallSites === undefined) {
			mappedInlineCallSites = new Map();
		}
		mappedInlineCallSites.set(inner, mapped);
		return mapped;
	};
	const appendInstruction = (instruction: Instruction, range: SourceRange | null): number => {
		const index = generatedInstructions.length;
		generatedInstructions.push(instruction);
		generatedRanges.push(range);
		return index;
	};

	if (callee.meta.numParams > argCount) {
		appendInstruction({
			op: OpCode.LOADNIL,
			a: mapRegister(argCount),
			b: callee.meta.numParams - argCount,
			c: 0,
			format: 'ABC',
			rkMask: 0,
			target: null,
			inlineCallSites: inlinePrefix,
		}, calleeEntryRange);
	}

	for (let i = 0; i < calleeCount; i += 1) {
		const mappedStart = generatedInstructions.length;
		oldToNewStart[i] = mappedStart;
		const instruction = instructions[i];
		const range = ranges[i];
		if (instruction.op === OpCode.RET) {
			const statementRange = instruction.statementRange === undefined
				? undefined
				: duplicateStatementRange(instruction.statementRange, statementRanges);
			const inlineCallSites = mapInlineCallSites(instruction.inlineCallSites);
			const copied = Math.min(decodeValueCount(instruction.b, 0), resultCount);
			const retBase = mapRegister(instruction.a);
			for (let offset = 0; offset < copied; offset += 1) {
				appendInstruction({
					op: OpCode.MOV,
					a: callBase + offset,
					b: retBase + offset,
					c: 0,
					format: 'ABC',
					rkMask: 0,
					target: null,
					statementRange,
					inlineCallSites,
				}, range);
			}
			if (resultCount > copied) {
				appendInstruction({
					op: OpCode.LOADNIL,
					a: callBase + copied,
					b: resultCount - copied,
					c: 0,
					format: 'ABC',
					rkMask: 0,
					target: null,
					statementRange,
					inlineCallSites,
				}, range);
			}
			const jumpIndex = appendInstruction({
				op: OpCode.JMP,
				a: 0,
				b: 0,
				c: 0,
				format: 'AsBx',
				rkMask: 0,
				target: null,
				statementRange,
				inlineCallSites,
			}, range);
			pendingExitJumps.push(jumpIndex);
			continue;
		}

		const mapped = cloneDuplicatedInstruction(instruction, statementRanges);
		mapped.inlineCallSites = mapInlineCallSites(instruction.inlineCallSites);
		switch (mapped.op) {
			case OpCode.MOV:
			case OpCode.LOADKR:
			case OpCode.UNM:
			case OpCode.NOT:
			case OpCode.LEN:
			case OpCode.BNOT:
				mapped.a = mapRegister(mapped.a);
				mapped.b = mapRegister(mapped.b);
				break;

			case OpCode.KBOOL:
			case OpCode.KSMI:
			case OpCode.LOADK:

			case OpCode.GETGL:
			case OpCode.GETI:
			case OpCode.GETFIELD:
			case OpCode.NEWT:
			case OpCode.TDUP:
			case OpCode.MFC0:
				mapped.a = mapRegister(mapped.a);
				if (mapped.op === OpCode.GETI || mapped.op === OpCode.GETFIELD) {
					mapped.b = mapRegister(mapped.b);
				}
				break;
			case OpCode.LOAD_MEM_D:
				mapped.a = mapRegister(mapped.a);
				mapped.b = mapRegister(mapped.b);
				break;
			case OpCode.SELF:
				mapped.a = mapRegister(mapped.a);
				mapped.b = mapRegister(mapped.b);
				break;
			case OpCode.LOADNIL:
				mapped.a = mapRegister(mapped.a);
				break;
			case OpCode.GETT:
				mapped.a = mapRegister(mapped.a);
				mapped.b = mapRegister(mapped.b);
				mapped.c = remapRkOperand(mapped.c);
				break;
			case OpCode.SETT:
				mapped.a = mapRegister(mapped.a);
				mapped.b = remapRkOperand(mapped.b);
				mapped.c = remapRkOperand(mapped.c);
				break;
			case OpCode.SETI:
			case OpCode.SETFIELD:
				mapped.a = mapRegister(mapped.a);
				mapped.c = remapRkOperand(mapped.c);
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
				mapped.a = mapRegister(mapped.a);
				mapped.b = remapRkOperand(mapped.b);
				mapped.c = remapRkOperand(mapped.c);
				break;
			case OpCode.EQ:
			case OpCode.LT:
			case OpCode.LE:
				mapped.b = remapRkOperand(mapped.b);
				mapped.c = remapRkOperand(mapped.c);
				break;
			case OpCode.CONCATN:
				mapped.a = mapRegister(mapped.a);
				mapped.b = mapRegister(mapped.b);
				break;
			case OpCode.JMPIF:
			case OpCode.JMPIFNOT:
			case OpCode.ISNEXT:
			case OpCode.ITERN:
			case OpCode.ITERL:
			case OpCode.FORPREP:
			case OpCode.FORLOOP:
				mapped.a = mapRegister(mapped.a);
				break;

			case OpCode.SETGL:
			case OpCode.ERRNNIL:
			case OpCode.MTC0:
				mapped.a = mapRegister(mapped.a);
				break;
			case OpCode.STORE_MEM_D:
				mapped.a = mapRegister(mapped.a);
				mapped.b = mapRegister(mapped.b);
				break;
			case OpCode.JMP:
				if (mapped.a !== 0) return null;
				break;
			case OpCode.GETUP: {
				const desc = callee.meta.upvalueDescs[mapped.b];
				if (!desc) {
					throw new Error('[ProgramOptimizer] Missing callee upvalue descriptor.');
				}
				if (desc.inStack) {
					mapped.op = OpCode.MOV;
					mapped.a = mapRegister(mapped.a);
					mapped.b = desc.index;
					mapped.c = 0;
					mapped.format = 'ABC';
					mapped.rkMask = 0;
					mapped.target = null;
					mapped.callProtoIndex = null;
					mapped.symbolicReloc = undefined;
					break;
				}
				mapped.a = mapRegister(mapped.a);
				mapped.b = desc.index;
				break;
			}
			case OpCode.SETUP: {
				const desc = callee.meta.upvalueDescs[mapped.b];
				if (!desc) {
					throw new Error('[ProgramOptimizer] Missing callee upvalue descriptor.');
				}
				if (desc.inStack) {
					const source = mapRegister(mapped.a);
					mapped.op = OpCode.MOV;
					mapped.a = desc.index;
					mapped.b = source;
					mapped.c = 0;
					mapped.format = 'ABC';
					mapped.rkMask = 0;
					mapped.target = null;
					mapped.callProtoIndex = null;
					mapped.symbolicReloc = undefined;
					break;
				}
				mapped.a = mapRegister(mapped.a);
				mapped.b = desc.index;
				break;
			}
			case OpCode.SETLIST:
			case OpCode.VARARG:
			case OpCode.TBC:
			case OpCode.CLOSURE:
			case OpCode.RET:
			case OpCode.RFE:
				return null;
			case OpCode.CALL:
				mapped.a = mapRegister(mapped.a);
				break;
			case OpCode.STORE_MEM_WORDS:
				mapped.a = mapRegister(mapped.a);
				mapped.b = remapRkOperand(mapped.b);
				break;
			default:
				break;
			}
			const mappedIndex = appendInstruction(mapped, range);
			if (isJump(mapped)) {
				pendingCalleeJumps.push({ localIndex: mappedIndex, target: getJumpTarget(instruction) });
			}
		}

	const exitIndex = generatedInstructions.length;
	for (let i = 0; i < pendingExitJumps.length; i += 1) {
		generatedInstructions[pendingExitJumps[i]].target = exitIndex;
	}
	for (let i = 0; i < pendingCalleeJumps.length; i += 1) {
		const pending = pendingCalleeJumps[i];
		if (pending.target < 0 || pending.target > calleeCount) {
			throw new Error(`[ProgramOptimizer] Invalid inlined jump target ${pending.target}.`);
		}
		const mappedTarget = pending.target === calleeCount ? exitIndex : oldToNewStart[pending.target];
		generatedInstructions[pending.localIndex].target = mappedTarget;
	}

	const expansion: InstructionSet = {
		instructions: generatedInstructions,
		ranges: generatedRanges,
	};
	if (callee.localSlots.length !== 0) {
		expansion.inlineLocalSlots = callee.localSlots.map(slot => ({
			argumentIndex: slot.argumentIndex,
			name: slot.name,
			isConst: slot.isConst,
			registerIndex: mapRegister(slot.registerIndex),
			definition: slot.definition,
			scope: slot.scope,
			inlineCallSites: mapInlineCallSites(slot.inlineCallSites),
		}));
	}
	return expansion;
};

const inlineCallAtIndex = (
	set: InstructionSet,
	callIndex: number,
	expansion: InstructionSet,
): InstructionSet => {
	const { instructions, ranges } = set;
	const count = instructions.length;
	const expansionCount = expansion.instructions.length;
	const nextCount = count - 1 + expansionCount;
	const nextInstructions: Instruction[] = new Array(nextCount);
	const nextRanges: Array<SourceRange | null> = new Array(nextCount);
	const origin = new Array<number>(nextCount).fill(-1);
	const indexMap = new Array<number>(count + 1);
	let writeIndex = 0;
	for (let i = 0; i < count; i += 1) {
		if (i === callIndex) {
			indexMap[i] = writeIndex;
			const localStart = writeIndex;
			for (let j = 0; j < expansionCount; j += 1) {
				const instruction = cloneInstruction(expansion.instructions[j]);
				if (isJump(instruction)) {
					instruction.target = localStart + getJumpTarget(instruction);
				}
				nextInstructions[writeIndex] = instruction;
				nextRanges[writeIndex] = expansion.ranges[j];
				writeIndex += 1;
			}
			continue;
		}
		indexMap[i] = writeIndex;
		nextInstructions[writeIndex] = instructions[i];
		nextRanges[writeIndex] = ranges[i];
		origin[writeIndex] = i;
		writeIndex += 1;
	}
	indexMap[count] = nextCount;

	for (let i = 0; i < nextCount; i += 1) {
		const sourceIndex = origin[i];
		if (sourceIndex < 0) {
			continue;
		}
		const instruction = nextInstructions[i];
		if (!isJump(instruction)) {
			continue;
		}
		const oldTarget = getJumpTarget(instructions[sourceIndex]);
		instruction.target = oldTarget === count ? nextCount : indexMap[oldTarget];
	}

	return { instructions: nextInstructions, ranges: nextRanges };
};

const inlineFunctionCalls = (
	set: InstructionSet,
	context: OptimizationContext,
): InstructionSet => {
	if (set.instructions.length === 0 || hasDynamicTopUsage(set.instructions)) {
		return set;
	}
	const initialCount = set.instructions.length;
	const maxCount = initialCount + MAX_INLINE_GROWTH;
	const inlineLocalSlots: LocalSlotDebug[] = [];
	const calleeCache = new Map<number, InlineCallee | null>();
	const getInlineCallee = (protoIndex: number): InlineCallee | null => {
		const cached = calleeCache.get(protoIndex);
		if (cached !== undefined) {
			return cached;
		}
		const instructionSet = context.getProtoInstructionSet(protoIndex);
		if (!instructionSet) {
			calleeCache.set(protoIndex, null);
			return null;
		}
		const meta = context.getProtoMeta(protoIndex);
		if (meta.isVararg || instructionSet.instructions.length === 0 || instructionSet.instructions.length > MAX_INLINE_LOOP_CALLEE_INSTRUCTIONS) {
			calleeCache.set(protoIndex, null);
			return null;
		}
		if (hasDynamicTopUsage(instructionSet.instructions)) {
			calleeCache.set(protoIndex, null);
			return null;
		}
		let hasReturn = false;
		for (let i = 0; i < instructionSet.instructions.length; i += 1) {
			const instruction = instructionSet.instructions[i];
			if (instruction.op === OpCode.RET) {
				if (instruction.b === 0) {
					calleeCache.set(protoIndex, null);
					return null;
				}
				hasReturn = true;
				continue;
			}
			// HALT latches the current physical frame depth; inlining it would change machine state.
			if (instruction.op === OpCode.CLOSURE
				|| instruction.op === OpCode.VARARG
				|| instruction.op === OpCode.HALT
				|| instruction.op === OpCode.RFE) {
				calleeCache.set(protoIndex, null);
				return null;
			}
			if (instruction.op === OpCode.CALL && (instruction.b === 0 || instruction.c === 0)) {
				calleeCache.set(protoIndex, null);
				return null;
			}
		}
		if (!hasReturn) {
			calleeCache.set(protoIndex, null);
			return null;
		}
		const callee: InlineCallee = {
			functionId: context.getProtoFunctionId(protoIndex),
			localSlots: instructionSet.virtualFrame?.localSlots ?? context.getProtoLocalSlots(protoIndex),
			meta: instructionSet.virtualFrame === undefined ? meta : { ...meta, maxStack: instructionSet.virtualFrame.maxStack },
			set: instructionSet,
		};
		calleeCache.set(protoIndex, callee);
		return callee;
	};

	// Expansions cannot introduce CLOSURE. Without one, only statically
	// linked calls can inline and there are no open stack cells to track.
	const hasClosures = set.instructions.some(instruction => instruction.op === OpCode.CLOSURE);
	const callIndices: number[] = [];
	const isCandidate = (call: Instruction): boolean => {
		if (call.op !== OpCode.CALL) return false;
		if (hasClosures) return true;
		if (call.callProtoIndex == null) return false;
		return getInlineCallee(call.callProtoIndex)?.meta.upvalueDescs.length === 0;
	};
	for (let index = 0; index < initialCount; ++index) {
		if (set.ranges[index] !== null && isCandidate(set.instructions[index])) callIndices.push(index);
	}
	let current = set;
	let inlinedCalls = 0;
	while (callIndices.length !== 0 && inlinedCalls < MAX_INLINE_CALLS_PER_FUNCTION && current.instructions.length < maxCount) {
		const { instructions, ranges } = current;
		const blocks = buildBasicBlocks(instructions);
		const graph = buildBlockGraph(instructions, blocks);
		const maxRegister = computeMaxRegister(instructions);
		const inMaps = hasClosures ? computeClosureInForInlining(instructions, context, blocks, graph) : undefined;
		const openIn = hasClosures ? computeBlockOpenUpvaluesIn(
			instructions, blocks, graph, maxRegister, context.getClosureUpvalues,
		) : undefined;
		const loopDepth = computeInlineLoopDepth(instructions);
		let liveOut: Uint8Array[] | undefined;
		let blockIndex = -1;
		let cursor = 0;
		let closures: Map<number, number> | undefined;
		let open: Uint8Array | undefined;
		let inlined = false;
		for (let candidate = 0; candidate < callIndices.length; ++candidate) {
			const index = callIndices[candidate];
			const call = instructions[index];
			if (inMaps && openIn) {
				if (blockIndex < 0 || index >= blocks[blockIndex].end) {
					do { ++blockIndex; } while (index >= blocks[blockIndex].end);
					cursor = blocks[blockIndex].start;
					closures = inMaps[blockIndex];
					open = openIn[blockIndex];
				}
				for (; cursor < index; ++cursor) {
					visitInstructionOpenUpvalueRegisters(instructions[cursor], maxRegister,
						context.getClosureUpvalues, open!, markOpenUpvalueRegister);
					applyClosureTransferForInlining(closures!, instructions[cursor], context);
				}
			}
			const closureProtoIndex = closures?.get(call.a);
			const protoIndex = call.callProtoIndex ?? closureProtoIndex;
			if (protoIndex === undefined) continue;
			const callee = getInlineCallee(protoIndex);
			// A linked proto identifies code, not the closure owning its upvalues.
			if (!callee || callee.functionId === context.currentFunctionId
				|| inlineCallChainContainsFunction(call.inlineCallSites ?? ROOT_INLINE_CALL_SITES, callee.functionId)
				|| (closureProtoIndex !== protoIndex && callee.meta.upvalueDescs.length !== 0)
				|| callee.set.instructions.length > (loopDepth[index] === 0
					? MAX_INLINE_CALLEE_INSTRUCTIONS : MAX_INLINE_LOOP_CALLEE_INSTRUCTIONS)) continue;

			liveOut ??= computeInstructionLivenessAt(
				instructions, maxRegister, callIndices, context.getClosureUpvalues, 'out',
				computeBlockLiveness(instructions, maxRegister, context.getClosureUpvalues, blocks, graph),
			);
			if (!inlineFrameFitsCaller(call, callee, liveOut[candidate], open)) continue;
			const expansion = buildInlineExpansion(call, ranges[index]!, callee);
			if (!expansion || instructions.length - 1 + expansion.instructions.length > maxCount) continue;
			current = inlineCallAtIndex(current, index, expansion);
			if (expansion.inlineLocalSlots !== undefined) inlineLocalSlots.push(...expansion.inlineLocalSlots);
			// A replacement can change earlier live-outs, so reconsider sites in
			// source order. Only the inserted instructions need discovery.
			const delta = expansion.instructions.length - 1;
			for (let i = candidate + 1; i < callIndices.length; ++i) callIndices[i] += delta;
			let write = candidate;
			for (let i = index; i <= index + delta; ++i) {
				if (current.ranges[i] === null || !isCandidate(current.instructions[i])) continue;
				if (write === candidate) callIndices[write] = i;
				else callIndices.splice(write, 0, i);
				++write;
			}
			if (write === candidate) callIndices.splice(candidate, 1);
			++inlinedCalls;
			inlined = true;
			break;
		}
		if (!inlined) break;
	}
	return inlineLocalSlots.length === 0
		? current
		: { ...current, inlineLocalSlots };
};

export const optimizeInstructions = (
	instructions: Instruction[],
	ranges: Array<SourceRange | null>,
	level: OptimizationLevel,
	context?: OptimizationContext,
): InstructionSet => {
	if (level === 0) {
		return { instructions, ranges };
	}
	let current = cleanupControlFlow({ instructions, ranges });
	if (level === 1) {
		return current;
	}
	if (!context) {
		throw new Error('[ProgramOptimizer] Optimization context is required for level 2+.');
	}
	let inlineLocalSlots: LocalSlotDebug[] | undefined;
	if (level === 3) {
		current = inlineFunctionCalls(current, context);
		inlineLocalSlots = current.inlineLocalSlots;
		current = cleanupControlFlow(current);
	}
	current = cleanupControlFlow(applyGlobalOptimizations(current, context));
	if (inlineLocalSlots !== undefined) {
		current.inlineLocalSlots = inlineLocalSlots;
	}
	return current;
};
