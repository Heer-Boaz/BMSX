import { IndexWorklist } from '../../../collections/index_worklist';
import type { ValueTag } from '../../../../../machine/ts/spec/blua32/value_tag';
import { VALUE_MEMORY_TAG_OFFSET } from '../../../../../machine/ts/spec/blua32/memory_access_kind';
import { ValueOperation, NumericOperation, IR_WRITES_A, MemoryOperation, TableOperation, ReturnSource, CallOperation, type InstructionOperation, decodeValueCount } from '../ir_opcode';
import { ValueMoveKind } from '../../../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../../../machine/ts/spec/blua32/opcode';
import type { SourceRange } from '../../source_range';
import type {
	OuterBindingDebug,
	InlineCallSite,
	LocalSlotDebug,
	ProgramConstant,
	Proto,
	UpvalueDesc,
} from '../program';
import { inlineCallChainContainsFunction, ROOT_INLINE_CALL_SITES } from '../inline_debug';
import { MAX_EXT_CONST, MAX_EXT_REGISTER_A } from '../../../../../machine/ts/spec/blua32/instruction_format';
import { buildBasicBlocks, buildBlockGraph, getJumpTarget, isJump, isSkipInstruction, remapInstructions, rewriteBranchTargets, visitBranchTargets, type Block } from '../control_flow';
import {
	cloneDuplicatedInstruction,
	cloneInstruction,
	computeMaxRegister,
	duplicateStatementRange,
} from './instructions';
import { applyGlobalOptimizations } from './ssa';
import {
	computeBlockOpenUpvaluesIn,
	computeInstructionLivenessAt,
	visitInstructionOpenUpvalueRegisters,
} from './liveness';
import { eliminateDeadStores } from './dead_stores';
import { scalarReplacePrivateTables } from './table_scalar_replacement';
import { inferSsaValueTypes, nullableWordReference, replacesSupervisorContext, SsaValueType, wordValueWidth, WordValueWidth } from './value_types';
import { wordValueTag } from '../word_values';
import { integerConstant } from '../../number';
import {
	ConstValueKind,
	constValueForOptimization,
	evaluateBinary,
	evaluateComparison,
	evaluateUnary,
	getImmediateConstValue,
	replaceWithConst,
	replaceWithJump,
	type ConstValue,
	constPoolValueForOptimization,
	loadKConstValueForOptimization,
} from './values';

import type { ProgramCodeFunctionTarget } from '../program_object';

export type InstructionFormat = 'ABC' | 'ABx' | 'AsBx';

export type Instruction = {
	op: InstructionOperation;
	a: number;
	b: number;
	c: number;
	disp?: number;
	binary32Store?: true;
	languageArithmetic?: true;
	numericOrderOnly?: true;
	fieldGrowthSlots?: number;
	freshReceiver?: true | 'distinctField';
	scalarLiteralList?: boolean;
	literalArrayCapacity?: number;
	literalKeyLane?: 'string' | 'sequence' | 'denseSequence';
	format: InstructionFormat;
	rkMask: number;
	target: number | null;
	branchTargets?: readonly number[];
	callProtoIndex?: number | null;
	/** This call is an externally observed instruction boundary. */
	retainCall?: boolean;
	tableConstructor?: true;
	softwarePairSelection?: 0 | typeof VALUE_MEMORY_TAG_OFFSET;
	softwareCall?: ProgramCodeFunctionTarget;
	/** Language type of a fixed, single-payload firmware return. */
	softwareResultTag?: ValueTag.String | ValueTag.Float | ValueTag.Table | ValueTag.Record | ValueTag.Array;
	/** Language-level result ordinals, nil-padded across shorter RETs. This
	 * proof does not imply a fixed count or a compact transfer. */
	callResultTypes?: Uint16Array;
	/** Proven language type and word representation constructed by FromWords.
	 * The explicit value constructor preserves this proof through copy cleanup. */
	valueResultType?: SsaValueType;
	/** Result wire of a physically allocated fixed direct callee. */
	directResultTypes?: Uint16Array;
	/** Lua operands immediately below A, borrowed as a dense physical pair vector. */
	borrowedPairs?: number;
	/** Only the explicit window is observed; the issuer frame identity is immaterial. */
	inlineSupervisorWindow?: true;
	/** The exception return may resume this instruction's continuation. */
	resumableSupervisorCall?: true;
	/** A runtime descriptor may capture any existing register or upvalue. */
	unknownFunctionBinding?: true;
	/** Static capture descriptors read by a firmware binding on this frame. */
	boundFunctionProto?: number;
	symbolicReloc?: ProgramCodeFunctionTarget;
	/** Same-image JAL target selected after register allocation. */
	jumpProtoIndex?: number;
	statementRange?: SourceRange;
	resumeRange?: SourceRange;
	/** Stable continuation role for compiler-generated code without authored statements. */
	resumeId?: string;
	inlineCallSites?: ReadonlyArray<InlineCallSite>;
};

export type OptimizationLevel = 0 | 1 | 2 | 3;

type OptimizationProtoMeta = Pick<Proto, 'numParams' | 'isVararg' | 'maxStack' | 'upvalueDescs'>;

export type OptimizationContext = {
	currentFunctionId: string;
	constPool: ReadonlyArray<ProgramConstant>;
	constIndex: (value: ProgramConstant) => number;
	getClosureUpvalues: (protoIndex: number) => ReadonlyArray<UpvalueDesc>;
	getProtoMeta: (protoIndex: number) => OptimizationProtoMeta;
	getProtoInstructionSet: (protoIndex: number) => PreparedInstructionSet | null;
	getProtoFunctionId: (protoIndex: number) => string;
	relocatedConstIndices: ReadonlySet<number>;
	closureWrittenRegisters: ReadonlySet<number>;
};

export type InstructionSet = {
	instructions: Instruction[];
	ranges: Array<SourceRange | null>;
	inlineLocalSlots?: LocalSlotDebug[];
	inlineOuterBindings?: OuterBindingDebug[];
};

export type PreparedInstructionSet = InstructionSet & {
	reserveWindow?: boolean;
	virtualFrame: {
		maxStack: number;
		localSlots: ReadonlyArray<LocalSlotDebug>;
		outerBindings: ReadonlyArray<OuterBindingDebug>;
	};
};

type InstructionRegisterOperand = 'a' | 'b' | 'c';

const RK_B = 1;
const RK_C = 2;

const markOpenUpvalueRegister = (openUpvalues: Uint8Array, register: number): void => {
	openUpvalues[register] = 1;
};

const getConstForOperand = (
	operand: number,
	useRk: boolean,
	constants: Map<number, ConstValue>,
	context: OptimizationContext,
): ConstValue | null | undefined => {
	if (useRk && operand < 0) {
		const constIndex = -1 - operand;
		return constPoolValueForOptimization(context, constIndex);
	}
	return constants.get(operand);
};

const recordRegisterConstant = (
	constants: Map<number, ConstValue>,
	context: OptimizationContext,
	register: number,
	value: ConstValue,
): void => {
	if (context.closureWrittenRegisters.has(register)) {
		constants.delete(register);
		return;
	}
	constants.set(register, value);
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

export const removeUnreachable = (set: InstructionSet): InstructionSet => {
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
			case CallOperation.Return:
			case OpCode.RFE:
				break;
			case OpCode.JMP:
			case OpCode.JAL: {
				pushWorklistCandidate(worklist, getJumpTarget(instruction), count);
				break;
			}
			case OpCode.JREG:
				for (const target of instruction.branchTargets!) pushWorklistCandidate(worklist, target, count);
				break;
			case NumericOperation.Equal:
			case NumericOperation.Less:
			case NumericOperation.LessEqual:
			case OpCode.FEQ: case OpCode.FLT: case OpCode.FLE:
			case OpCode.IEQ: case OpCode.ILT: case OpCode.ILE: case OpCode.LTU: case OpCode.LEU: {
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

const simplifyCompareBool = (set: InstructionSet): InstructionSet => {
	const { instructions, ranges } = set;
	const count = instructions.length;
	if (count < 4) {
		return set;
	}
	const inboundTargets = new Array<number>(count).fill(0);
	const countTarget = (target: number) => { if (target < count) inboundTargets[target] += 1; };
	for (const instruction of instructions) {
		visitBranchTargets(instruction, countTarget);
	}
	const keep = new Array<boolean>(count).fill(true);
	let removed = 0;
	for (let i = 0; i + 3 < count; i += 1) {
		const loadTrue = instructions[i];
		const compare = instructions[i + 1];
		const jump = instructions[i + 2];
		const loadFalse = instructions[i + 3];
		if (loadTrue.op !== OpCode.KTRUE || loadTrue.b !== 0 || loadTrue.c !== 0) {
			continue;
		}
		if (loadFalse.op !== OpCode.KFALSE || loadFalse.b !== 0 || loadFalse.c !== 0) {
			continue;
		}
		if (loadTrue.a !== loadFalse.a) {
			continue;
		}
		if (compare.op !== NumericOperation.Equal && compare.op !== NumericOperation.Less && compare.op !== NumericOperation.LessEqual) {
			continue;
		}
		if (compare.format !== 'ABC') {
			continue;
		}
		if (jump.op !== OpCode.JMP || jump.a !== 0 || jump.format !== 'AsBx') {
			continue;
		}
		if (getJumpTarget(jump) !== i + 4) {
			continue;
		}
		if (inboundTargets[i + 2] > 0) {
			continue;
		}
		compare.a ^= 1;
		keep[i + 2] = false;
		removed += 1;
	}
	if (removed === 0) {
		return set;
	}
	return remapInstructions(instructions, ranges, keep, true);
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

const equalConstMaps = (left: Map<number, ConstValue>, right: Map<number, ConstValue>): boolean => {
	if (left.size !== right.size) {
		return false;
	}
	for (const [reg, value] of left) {
		const other = right.get(reg);
		if (!other || other.constIndex !== value.constIndex) {
			return false;
		}
	}
	return true;
};

/** Update the block's owned input map without allocating a map per predecessor
 * join. Start from the smallest output; only facts present on every edge survive. */
const mergeBlockConstants = (
	input: Map<number, ConstValue>, predecessors: readonly number[], outputs: readonly Map<number, ConstValue>[],
): boolean => {
	let smallest = outputs[predecessors[0]];
	for (let index = 1; index < predecessors.length; ++index) {
		const candidate = outputs[predecessors[index]];
		if (candidate.size < smallest.size) smallest = candidate;
	}
	let changed = false, shared = 0;
	entries: for (const [register, value] of smallest) {
		for (const predecessor of predecessors) {
			if (outputs[predecessor].get(register)?.constIndex !== value.constIndex) continue entries;
		}
		++shared;
		if (input.get(register)?.constIndex !== value.constIndex) {
			input.set(register, value);
			changed = true;
		}
	}
	if (shared !== input.size) for (const [register, value] of input) {
		for (const predecessor of predecessors) {
			if (outputs[predecessor].get(register)?.constIndex === value.constIndex) continue;
			input.delete(register);
			changed = true;
			break;
		}
	}
	return changed;
};

const computeBlockConstantIn = (
	instructions: Instruction[],
	blocks: Block[],
	context: OptimizationContext,
): Array<Map<number, ConstValue>> => {
	const { predecessors, successors } = buildBlockGraph(instructions, blocks);
	const blockCount = blocks.length;
	const inMaps: Array<Map<number, ConstValue>> = new Array(blockCount);
	const outMaps: Array<Map<number, ConstValue>> = new Array(blockCount);
	for (let i = 0; i < blockCount; i += 1) {
		inMaps[i] = new Map();
		outMaps[i] = new Map();
	}
	const nilConst = constValueForOptimization(null, context.constIndex(null));
	const initialized = new Uint8Array(blockCount);
	let pending = new IndexWorklist(blockCount), nextRound = new IndexWorklist(blockCount);
	for (let block = 0; block < blockCount; ++block) pending.add(block);
	while (pending.length !== 0 || nextRound.length !== 0) {
		// Keep the original forward-round order: transfers intern constants,
		// so changing their first discovery order would change pool indices.
		if (pending.length === 0) { const finished = pending; pending = nextRound; nextRound = finished; }
		const blockIndex = pending.take();
		const preds = predecessors[blockIndex];
		// The function-entry edge supplies unknown argument values even
		// when instruction zero is also the target of a loop backedge.
		const changed = blockIndex !== 0 && preds.length !== 0
			&& mergeBlockConstants(inMaps[blockIndex], preds, outMaps);
		if (initialized[blockIndex] && !changed) continue;
		initialized[blockIndex] = 1;
		const constants = new Map(inMaps[blockIndex]);
		const block = blocks[blockIndex];
		for (let i = block.start; i < block.end; i += 1) {
			const instruction = instructions[i];
			const immediate = getImmediateConstValue(instruction, context);
			if (immediate) {
				recordRegisterConstant(constants, context, instruction.a, immediate);
				continue;
			}
			switch (instruction.op) {
				case OpCode.JREG:
					if (instruction.c !== 0) constants.delete(instruction.b);
					break;
				case OpCode.MOV: {
					const source = instruction.c === ValueMoveKind.Copy ? constants.get(instruction.b) : undefined;
					if (source) {
						recordRegisterConstant(constants, context, instruction.a, source);
					} else {
						constants.delete(instruction.a);
					}
					break;
				}
				case OpCode.LOADK: {
					const value = loadKConstValueForOptimization(instruction, context);
					if (value) {
						recordRegisterConstant(constants, context, instruction.a, value);
					} else {
						constants.delete(instruction.a);
					}
					break;
				}
				case OpCode.LOADNIL: {
					for (let offset = 0; offset < instruction.b; offset += 1) {
						recordRegisterConstant(constants, context, instruction.a + offset, nilConst);
					}
					break;
				}
				case NumericOperation.Negate:
				case NumericOperation.BitwiseNot: case OpCode.BNOT: {
					const operand = constants.get(instruction.b);
					if (operand) {
						const result = evaluateUnary(instruction.op, operand);
						if (result !== undefined) {
							recordRegisterConstant(
								constants,
								context,
								instruction.a,
								constValueForOptimization(result, context.constIndex(result)),
							);
							break;
						}
					}
					constants.delete(instruction.a);
					break;
				}
				case NumericOperation.FloorDivide: case NumericOperation.Modulus: case NumericOperation.Divide:
				case OpCode.ADD:
				case OpCode.SUB:
				case OpCode.MUL:
				case OpCode.MOD:
				case OpCode.FLOORDIV:

				case NumericOperation.BitwiseAnd: case OpCode.BAND:
				case NumericOperation.BitwiseOr: case OpCode.BOR:
				case NumericOperation.BitwiseXor: case OpCode.BXOR:
				case NumericOperation.ShiftLeft: case OpCode.SHL:
				case NumericOperation.ShiftRight: case OpCode.SHR: {
					const left = getConstForOperand(instruction.b, (instruction.rkMask & RK_B) !== 0, constants, context);
					const right = getConstForOperand(instruction.c, (instruction.rkMask & RK_C) !== 0, constants, context);
					if (left && right) {
						const result = evaluateBinary(instruction, left, right);
						if (result !== undefined) {
							recordRegisterConstant(
								constants,
								context,
								instruction.a,
								constValueForOptimization(result, context.constIndex(result)),
							);
							break;
						}
					}
					constants.delete(instruction.a);
					break;
				}
				case OpCode.LOADKR:
				case TableOperation.Get:
				case TableOperation.GetInteger:
				case TableOperation.GetField:
				case OpCode.JAL:
				case CallOperation.ReadCapture:
				case OpCode.LOAD_MEM:
				case MemoryOperation.ReadPair:
				case OpCode.LOAD_MEM_D:
				case CallOperation.ReadCallable: case CallOperation.ReadLink:
				case CallOperation.ArgumentCount:
				case OpCode.MFC0:
					constants.delete(instruction.a);
					break;
				case CallOperation.Varargs: {
					const countValue = instruction.b === 0 ? null : decodeValueCount(instruction.b, 0);
					clearRegisterRange(constants, instruction.a, countValue);
					break;
				}
				case OpCode.SVC:
					clearRegisterRange(constants, instruction.a, instruction.b);
					break;
				case CallOperation.Call: {
					clearRegisterRange(constants, instruction.a, null);
					break;
				}
				default:
					if (IR_WRITES_A[instruction.op]) constants.delete(instruction.a);
					break;
			}
		}
		if (!equalConstMaps(constants, outMaps[blockIndex])) {
			outMaps[blockIndex] = constants;
			for (const successor of successors[blockIndex])
				(successor > blockIndex ? pending : nextRound).add(successor);
		}
	}
	return inMaps;
};

const foldConstants = (set: InstructionSet, context: OptimizationContext): InstructionSet => {
	const { instructions, ranges } = set;
	const count = instructions.length;
	if (count === 0) {
		return set;
	}
	const keep = new Array<boolean>(count).fill(true);
	let removed = 0;
	const blocks = buildBasicBlocks(instructions);
	const nilConst = constValueForOptimization(null, context.constIndex(null));
	const blockConstIn = computeBlockConstantIn(instructions, blocks, context);

	for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
		const block = blocks[blockIndex];
		const constants = new Map(blockConstIn[blockIndex]);
		for (let i = block.start; i < block.end; i += 1) {
			const instruction = instructions[i];
			const immediate = getImmediateConstValue(instruction, context);
			if (immediate) {
				recordRegisterConstant(constants, context, instruction.a, immediate);
				continue;
			}

			if (instruction.op === NumericOperation.Equal || instruction.op === NumericOperation.Less || instruction.op === NumericOperation.LessEqual
				|| instruction.op === OpCode.IEQ || instruction.op === OpCode.ILT || instruction.op === OpCode.ILE
				|| instruction.op === OpCode.LTU || instruction.op === OpCode.LEU) {
				const left = getConstForOperand(instruction.b, (instruction.rkMask & RK_B) !== 0, constants, context);
				const right = getConstForOperand(instruction.c, (instruction.rkMask & RK_C) !== 0, constants, context);
				if (left && right) {
					const result = evaluateComparison(instruction.op, left, right);
					if (result !== null) {
						const expected = instruction.a !== 0;
						const shouldSkip = result !== expected;
						if (shouldSkip) {
							replaceWithJump(instruction, Math.min(i + 2, count));
						} else if (i > 0 && isSkipInstruction(instructions[i - 1])) {
							replaceWithJump(instruction, i + 1);
						} else {
							keep[i] = false;
							removed += 1;
							continue;
						}
					}
				}
			}

			if (instruction.op === NumericOperation.Negate || instruction.op === OpCode.BNOT) {
				const operand = constants.get(instruction.b);
				if (operand) {
					const result = evaluateUnary(instruction.op, operand);
					if (result !== undefined) {
						const folded = replaceWithConst(instruction, instruction.a, result, context);
						recordRegisterConstant(constants, context, instruction.a, folded);
						continue;
					}
				}
			}

			if (
				instruction.op === OpCode.ADD
				|| instruction.op === OpCode.SUB
				|| instruction.op === OpCode.MUL
				|| instruction.op === OpCode.MOD
				|| instruction.op === OpCode.FLOORDIV

				|| instruction.op === OpCode.BAND
				|| instruction.op === OpCode.BOR
				|| instruction.op === OpCode.BXOR
				|| instruction.op === OpCode.SHL
				|| instruction.op === OpCode.SHR
			) {
				const left = getConstForOperand(instruction.b, (instruction.rkMask & RK_B) !== 0, constants, context);
				const right = getConstForOperand(instruction.c, (instruction.rkMask & RK_C) !== 0, constants, context);
				if (left && right) {
					const result = evaluateBinary(instruction, left, right);
					if (result !== undefined) {
						const folded = replaceWithConst(instruction, instruction.a, result, context);
						recordRegisterConstant(constants, context, instruction.a, folded);
						continue;
					}
				}
			}

			switch (instruction.op) {
				case OpCode.MOV: {
					const source = instruction.c === ValueMoveKind.Copy ? constants.get(instruction.b) : undefined;
					if (source) {
						recordRegisterConstant(constants, context, instruction.a, source);
					} else {
						constants.delete(instruction.a);
					}
					break;
				}
				case OpCode.LOADK: {
					const value = loadKConstValueForOptimization(instruction, context);
					if (value) {
						recordRegisterConstant(constants, context, instruction.a, value);
					} else {
						constants.delete(instruction.a);
					}
					break;
				}
				case OpCode.LOADNIL: {
					for (let offset = 0; offset < instruction.b; offset += 1) {
						recordRegisterConstant(constants, context, instruction.a + offset, nilConst);
					}
					break;
				}
				case CallOperation.Varargs: {
					const countValue = instruction.b === 0 ? null : decodeValueCount(instruction.b, 0);
					clearRegisterRange(constants, instruction.a, countValue);
					break;
				}
				case OpCode.SVC:
					clearRegisterRange(constants, instruction.a, instruction.b);
					break;
				case OpCode.JREG:
					if (instruction.c !== 0) constants.delete(instruction.b);
					break;
				case CallOperation.Call: {
					clearRegisterRange(constants, instruction.a, null);
					break;
				}
			case OpCode.LOADKR:
			case TableOperation.Get:
				case TableOperation.GetInteger:
				case TableOperation.GetField:
				case OpCode.JAL:
				case CallOperation.ReadCapture:
				case OpCode.LOAD_MEM:
				case MemoryOperation.ReadPair:
				case OpCode.LOAD_MEM_D:
				case CallOperation.ReadCallable: case CallOperation.ReadLink:
				case CallOperation.ArgumentCount:
				case OpCode.MFC0:
				case NumericOperation.Negate:


				case NumericOperation.BitwiseNot: case OpCode.BNOT:
				case NumericOperation.FloorDivide: case NumericOperation.Modulus: case NumericOperation.Divide:
				case OpCode.ADD:
				case OpCode.SUB:
				case OpCode.MUL:
				case OpCode.MOD:
				case OpCode.FLOORDIV:

				case NumericOperation.BitwiseAnd: case OpCode.BAND:
				case NumericOperation.BitwiseOr: case OpCode.BOR:
				case NumericOperation.BitwiseXor: case OpCode.BXOR:
				case NumericOperation.ShiftLeft: case OpCode.SHL:
				case NumericOperation.ShiftRight: case OpCode.SHR:
					constants.delete(instruction.a);
					break;
				default:
					if (IR_WRITES_A[instruction.op]) constants.delete(instruction.a);
					break;
			}
		}
	}

	if (removed === 0) {
		return set;
	}
	return remapInstructions(instructions, ranges, keep, true);
};

const resolveCopy = (register: number, copies: Map<number, number>): number => {
	let current = register;
	const visited = new Set<number>();
	while (true) {
		const next = copies.get(current);
		if (next === undefined) {
			return current;
		}
		if (visited.has(next)) {
			return current;
		}
		visited.add(next);
		current = next;
	}
};

const propagateValues = (set: InstructionSet, context: OptimizationContext): InstructionSet => {
	const { instructions } = set;
	const count = instructions.length;
	if (count === 0) {
		return set;
	}
	const blocks = buildBasicBlocks(instructions);
	const blockConstIn = computeBlockConstantIn(instructions, blocks, context);
	const nilConst = constValueForOptimization(null, context.constIndex(null));

	const invalidateCopiesUsing = (copies: Map<number, number>, register: number): void => {
		let updated = true;
		while (updated) {
			updated = false;
			for (const [dst, src] of copies) {
				if (src === register) {
					copies.delete(dst);
					updated = true;
					continue;
				}
				if (resolveCopy(src, copies) === register) {
					copies.delete(dst);
					updated = true;
				}
			}
		}
	};

	const killRegister = (constants: Map<number, ConstValue>, copies: Map<number, number>, register: number): void => {
		constants.delete(register);
		copies.delete(register);
		invalidateCopiesUsing(copies, register);
	};

	const clearCopiesTouchingOpenRange = (copies: Map<number, number>, start: number): void => {
		const toDelete: number[] = [];
		for (const [dst, src] of copies) {
			const resolved = resolveCopy(src, copies);
			if (dst >= start || resolved >= start) {
				toDelete.push(dst);
			}
		}
		for (let i = 0; i < toDelete.length; i += 1) {
			copies.delete(toDelete[i]);
		}
	};

	const setConst = (constants: Map<number, ConstValue>, copies: Map<number, number>, register: number, value: ConstValue): void => {
		killRegister(constants, copies, register);
		if (context.closureWrittenRegisters.has(register)) {
			return;
		}
		constants.set(register, value);
	};

	const setCopy = (constants: Map<number, ConstValue>, copies: Map<number, number>, register: number, source: number): void => {
		killRegister(constants, copies, register);
		if (context.closureWrittenRegisters.has(register) || context.closureWrittenRegisters.has(source)) {
			return;
		}
		copies.set(register, source);
	};

	const rewriteRkOperand = (
		instruction: Instruction,
		operand: number,
		maskBit: number,
		constants: Map<number, ConstValue>,
		copies: Map<number, number>,
	): number => {
		if ((instruction.rkMask & maskBit) === 0) {
			return resolveCopy(operand, copies);
		}
		if (operand < 0) {
			return operand;
		}
		const constant = constants.get(operand);
		if (
			constant
			&& constant.constIndex <= MAX_EXT_CONST
			// The burst store takes register values rather than RK string literals.
			&& !(instruction.op === OpCode.STORE_MEM_WORDS && constant.kind === ConstValueKind.String)
		) {
			return -1 - constant.constIndex;
		}
		return resolveCopy(operand, copies);
	};

	const rewriteCopyInstructionOperand = (instruction: Instruction, operand: InstructionRegisterOperand, copies: Map<number, number>): void => {
		const next = resolveCopy(instruction[operand], copies);
		if (next !== instruction[operand]) {
			instruction[operand] = next;
		}
	};

	const rewriteRkInstructionOperand = (
		instruction: Instruction,
		operand: InstructionRegisterOperand,
		maskBit: number,
		constants: Map<number, ConstValue>,
		copies: Map<number, number>,
	): void => {
		const next = rewriteRkOperand(instruction, instruction[operand], maskBit, constants, copies);
		if (next !== instruction[operand]) {
			instruction[operand] = next;
		}
	};

	for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
		const block = blocks[blockIndex];
		const constants = new Map(blockConstIn[blockIndex]);
		const copies = new Map<number, number>();

		for (let i = block.start; i < block.end; i += 1) {
			const instruction = instructions[i];
			const immediate = getImmediateConstValue(instruction, context);
			if (immediate) {
				setConst(constants, copies, instruction.a, immediate);
				continue;
			}

				switch (instruction.op) {
					case OpCode.MOV: {
						if (instruction.c !== ValueMoveKind.ReadBase && instruction.c !== ValueMoveKind.AddBase)
							rewriteCopyInstructionOperand(instruction, 'b', copies);
						if (instruction.c !== ValueMoveKind.Copy) break;
						const constant = constants.get(instruction.b);
						if (constant && constant.kind !== ConstValueKind.String) {
							replaceWithConst(instruction, instruction.a, constant.value, context);
							// The MOV is now an immediate const load. The tracking switch below
							// dispatches on the rewritten opcode (e.g. K0/KSMI) and would not
							// refresh constants[dst], leaving a stale constant from an earlier
							// use of this (reused) register and corrupting later folds. Record
							// the new constant for dst here.
							setConst(constants, copies, instruction.a, constant);
						}
						break;
					}
					case TableOperation.Get: {
						rewriteCopyInstructionOperand(instruction, 'b', copies);
						rewriteRkInstructionOperand(instruction, 'c', RK_C, constants, copies);
						break;
					}
					case TableOperation.GetInteger:
					case TableOperation.GetField: {
						rewriteCopyInstructionOperand(instruction, 'b', copies);
						break;
					}
					case TableOperation.Set: {
						rewriteCopyInstructionOperand(instruction, 'a', copies);
						rewriteRkInstructionOperand(instruction, 'b', RK_B, constants, copies);
						rewriteRkInstructionOperand(instruction, 'c', RK_C, constants, copies);
						break;
					}
					case TableOperation.SetInteger:
					case TableOperation.SetField: {
						rewriteCopyInstructionOperand(instruction, 'a', copies);
						rewriteRkInstructionOperand(instruction, 'c', RK_C, constants, copies);
						break;
					}
				case NumericOperation.FloorDivide: case NumericOperation.Modulus: case NumericOperation.Divide:
				case OpCode.ADD:
				case OpCode.SUB:
				case OpCode.MUL:
				case OpCode.MOD:
				case OpCode.FLOORDIV:
				case OpCode.FADD: case OpCode.FSUB: case OpCode.FMUL: case OpCode.FDIV:

				case NumericOperation.BitwiseAnd: case OpCode.BAND:
				case NumericOperation.BitwiseOr: case OpCode.BOR:
				case NumericOperation.BitwiseXor: case OpCode.BXOR:
				case NumericOperation.ShiftLeft: case OpCode.SHL:
				case NumericOperation.ShiftRight: case OpCode.SHR:
					case NumericOperation.Equal:
					case NumericOperation.Less:
					case NumericOperation.LessEqual:
					case OpCode.IEQ: case OpCode.ILT: case OpCode.ILE: case OpCode.LTU: case OpCode.LEU:
					case OpCode.FEQ: case OpCode.FLT: case OpCode.FLE: {
						rewriteRkInstructionOperand(instruction, 'b', RK_B, constants, copies);
						rewriteRkInstructionOperand(instruction, 'c', RK_C, constants, copies);
						break;
					}
				case NumericOperation.Negate:
				case ValueOperation.FromPayload: case OpCode.FNEG: case OpCode.ITOF: case OpCode.FTOI:
					case NumericOperation.BitwiseNot: case OpCode.BNOT: {
						rewriteCopyInstructionOperand(instruction, 'b', copies);
						break;
					}
					case ValueOperation.FromWords:
						rewriteCopyInstructionOperand(instruction, 'b', copies);
						rewriteCopyInstructionOperand(instruction, 'c', copies);
						break;
					case CallOperation.Return:
						if (instruction.b === 2 && instruction.c === ReturnSource.Registers)
							rewriteCopyInstructionOperand(instruction, 'a', copies);
						break;
				case CallOperation.WriteCapture:
				case OpCode.MTC0:
					case OpCode.STORE_MEM: {
						rewriteCopyInstructionOperand(instruction, 'a', copies);
						if (instruction.op === OpCode.STORE_MEM) {
							rewriteRkInstructionOperand(instruction, 'b', RK_B, constants, copies);
						}
						break;
					}
					case OpCode.STORE_MEM_WORDS: {
						rewriteRkInstructionOperand(instruction, 'b', RK_B, constants, copies);
						break;
					}
					case MemoryOperation.ReadPair:
					case OpCode.LOADKR:
					case OpCode.LOAD_MEM_D:
						rewriteCopyInstructionOperand(instruction, 'b', copies);
						break;
					case OpCode.STORE_MEM_D:
					case MemoryOperation.CopyPair:
						rewriteCopyInstructionOperand(instruction, 'a', copies);
						rewriteCopyInstructionOperand(instruction, 'b', copies);
						break;
					case OpCode.STORE_MEM_WORDS_D:
						rewriteCopyInstructionOperand(instruction, 'b', copies);
						break;
					case OpCode.LOAD_MEM: {
						rewriteRkInstructionOperand(instruction, 'b', RK_B, constants, copies);
						break;
					}
				default:
					break;
			}

			switch (instruction.op) {
				case OpCode.MOV: {
					if (instruction.c !== ValueMoveKind.Copy) { killRegister(constants, copies, instruction.a); break; }
					const constant = constants.get(instruction.b);
					if (constant) {
						setConst(constants, copies, instruction.a, constant);
					} else {
						const resolved = resolveCopy(instruction.b, copies);
						setCopy(constants, copies, instruction.a, resolved);
					}
					break;
				}
				case OpCode.JREG:
					if (instruction.c !== 0) killRegister(constants, copies, instruction.b);
					break;
				case OpCode.SVC:
					if (instruction.b === 0) rewriteCopyInstructionOperand(instruction, 'a', copies);
					else for (let slot = instruction.a; slot < instruction.a + instruction.b; slot++)
						killRegister(constants, copies, slot);
					break;
				case OpCode.LOADK: {
					const value = loadKConstValueForOptimization(instruction, context);
					if (value) {
						setConst(constants, copies, instruction.a, value);
					} else {
						killRegister(constants, copies, instruction.a);
					}
					break;
				}
				case OpCode.LOADNIL: {
					for (let offset = 0; offset < instruction.b; offset += 1) {
						setConst(constants, copies, instruction.a + offset, nilConst);
					}
					break;
				}
				case NumericOperation.Negate:
				case NumericOperation.BitwiseNot: case OpCode.BNOT: {
					const operand = constants.get(instruction.b);
					if (operand) {
						const result = evaluateUnary(instruction.op, operand);
						if (result !== undefined) {
							setConst(
								constants,
								copies,
								instruction.a,
								constValueForOptimization(result, context.constIndex(result)),
							);
							break;
						}
					}
					killRegister(constants, copies, instruction.a);
					break;
				}
				case NumericOperation.FloorDivide: case NumericOperation.Modulus: case NumericOperation.Divide:
				case OpCode.ADD:
				case OpCode.SUB:
				case OpCode.MUL:
				case OpCode.MOD:
				case OpCode.FLOORDIV:

				case NumericOperation.BitwiseAnd: case OpCode.BAND:
				case NumericOperation.BitwiseOr: case OpCode.BOR:
				case NumericOperation.BitwiseXor: case OpCode.BXOR:
				case NumericOperation.ShiftLeft: case OpCode.SHL:
				case NumericOperation.ShiftRight: case OpCode.SHR: {
					const left = getConstForOperand(instruction.b, (instruction.rkMask & RK_B) !== 0, constants, context);
					const right = getConstForOperand(instruction.c, (instruction.rkMask & RK_C) !== 0, constants, context);
					if (left && right) {
						const result = evaluateBinary(instruction, left, right);
						if (result !== undefined) {
							setConst(
								constants,
								copies,
								instruction.a,
								constValueForOptimization(result, context.constIndex(result)),
							);
							break;
						}
					}
					killRegister(constants, copies, instruction.a);
					break;
				}
				case OpCode.LOADKR:
				case TableOperation.Get:
				case TableOperation.GetInteger:
				case TableOperation.GetField:
				case OpCode.JAL:
				case CallOperation.ReadCapture:
				case OpCode.LOAD_MEM:
				case MemoryOperation.ReadPair:
				case OpCode.LOAD_MEM_D:
				case CallOperation.ReadCallable: case CallOperation.ReadLink:
				case CallOperation.ArgumentCount:
				case OpCode.MFC0:
					killRegister(constants, copies, instruction.a);
					break;
				case CallOperation.Varargs: {
					const countValue = instruction.b === 0 ? null : decodeValueCount(instruction.b, 0);
					if (countValue === null) {
						clearRegisterRange(constants, instruction.a, null);
						clearCopiesTouchingOpenRange(copies, instruction.a);
						break;
					}
					for (let offset = 0; offset < countValue; offset += 1) {
						killRegister(constants, copies, instruction.a + offset);
					}
					break;
				}
				case CallOperation.Call: {
					clearRegisterRange(constants, instruction.a, null);
					clearCopiesTouchingOpenRange(copies, instruction.a);
					break;
				}
				default:
					if (IR_WRITES_A[instruction.op]) killRegister(constants, copies, instruction.a);
					break;
			}
		}
	}

	return set;
};

const reorderSegments = (set: InstructionSet): InstructionSet => {
	const { instructions, ranges } = set;
	const count = instructions.length;
	if (count === 0) {
		return set;
	}
	for (let i = 0; i < count; i += 1) {
		if (instructions[i].op === OpCode.JREG || instructions[i].op === OpCode.JAL || isSkipInstruction(instructions[i])) {
			// Skip-next semantics depend on adjacency; reordering blocks would break them.
			return set;
		}
	}
	const blocks = buildBasicBlocks(instructions);
	if (blocks.length === 0) {
		return set;
	}
	const { blockForIndex } = buildBlockGraph(instructions, blocks);
	const skipped = new Array<boolean>(count).fill(false);
	for (let i = 0; i < count; i += 1) {
		if (isSkipInstruction(instructions[i]) && i + 1 < count) {
			skipped[i + 1] = true;
		}
	}

	type Segment = {
		blocks: number[];
		jumpTarget: number | null;
	};

	const segments: Segment[] = [];
	let current: Segment | null = null;
	for (let i = 0; i < blocks.length; i += 1) {
		if (!current) {
			current = { blocks: [], jumpTarget: null };
		}
		current.blocks.push(i);
		const block = blocks[i];
		const lastIndex = block.end - 1;
		const last = instructions[lastIndex];
		const terminates = last.op === OpCode.JMP || last.op === CallOperation.Return || last.op === OpCode.RFE;
		if (terminates) {
			segments.push(current);
			current = null;
		}
	}
	if (current) {
		segments.push(current);
	}

	const segmentOfBlock = new Array<number>(blocks.length);
	for (let segIndex = 0; segIndex < segments.length; segIndex += 1) {
		const segment = segments[segIndex];
		for (let i = 0; i < segment.blocks.length; i += 1) {
			segmentOfBlock[segment.blocks[i]] = segIndex;
		}
	}

	for (let segIndex = 0; segIndex < segments.length; segIndex += 1) {
		const segment = segments[segIndex];
		const lastBlockIndex = segment.blocks[segment.blocks.length - 1];
		const lastBlock = blocks[lastBlockIndex];
		const lastIndex = lastBlock.end - 1;
		const last = instructions[lastIndex];
		if (last.op !== OpCode.JMP || skipped[lastIndex]) {
			continue;
		}
		const target = getJumpTarget(last);
		if (target < 0 || target >= count) {
			continue;
		}
		const targetBlock = blockForIndex[target];
		segment.jumpTarget = segmentOfBlock[targetBlock];
	}

	const visited = new Array<boolean>(segments.length).fill(false);
	const order: number[] = [];
	const appendTrace = (start: number): void => {
		let currentIndex = start;
		while (!visited[currentIndex]) {
			visited[currentIndex] = true;
			order.push(currentIndex);
			const next = segments[currentIndex].jumpTarget;
			if (next === null || visited[next]) {
				break;
			}
			currentIndex = next;
		}
	};

	if (segments.length > 0) {
		appendTrace(segmentOfBlock[0]);
		for (let i = 0; i < segments.length; i += 1) {
			if (!visited[i]) {
				appendTrace(i);
			}
		}
	}

	let unchanged = true;
	for (let i = 0; i < order.length; i += 1) {
		if (order[i] !== i) {
			unchanged = false;
			break;
		}
	}
	if (unchanged) {
		return set;
	}

	const indexMap = new Array<number>(count);
	let newIndex = 0;
	const nextInstructions: Instruction[] = new Array(count);
	const nextRanges: Array<SourceRange | null> = new Array(count);
	for (let orderIndex = 0; orderIndex < order.length; orderIndex += 1) {
		const segment = segments[order[orderIndex]];
		for (let i = 0; i < segment.blocks.length; i += 1) {
			const block = blocks[segment.blocks[i]];
			for (let index = block.start; index < block.end; index += 1) {
				indexMap[index] = newIndex;
				nextInstructions[newIndex] = instructions[index];
				nextRanges[newIndex] = ranges[index];
				newIndex += 1;
			}
		}
	}

	for (let i = 0; i < nextInstructions.length; i += 1) {
		const instruction = nextInstructions[i];
		if (!isJump(instruction)) {
			continue;
		}
		const target = getJumpTarget(instruction);
		if (target === count) {
			instruction.target = newIndex;
			continue;
		}
		instruction.target = indexMap[target];
	}

	return { instructions: nextInstructions, ranges: nextRanges };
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
	outerBindings: ReadonlyArray<OuterBindingDebug>;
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
		if (instruction.op === CallOperation.Call && (instruction.b === 0 || instruction.c === 0)) {
			return true;
		}
		if (instruction.op === CallOperation.Return && instruction.b === 0) {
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
		case OpCode.JAL:
			closures.delete(instruction.a);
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
		case OpCode.SVC:
			clearRegisterRange(closures, instruction.a, instruction.b);
			return;
		case OpCode.LOADNIL:
			clearRegisterRange(closures, instruction.a, instruction.b);
			return;
		case CallOperation.Varargs: {
			const countValue = instruction.b === 0 ? null : decodeValueCount(instruction.b, 0);
			clearRegisterRange(closures, instruction.a, countValue);
			return;
		}
		case CallOperation.Call: {
			clearRegisterRange(closures, instruction.a, null);
			for (const register of closureWrittenRegisters) {
				closures.delete(register);
			}
			if (instruction.boundFunctionProto !== undefined && !closureWrittenRegisters.has(instruction.a))
				closures.set(instruction.a, instruction.boundFunctionProto);
			return;
		}
		case OpCode.LOADK:
		case OpCode.KNIL:
		case OpCode.KFALSE:
		case OpCode.KTRUE:
		case OpCode.K0:
		case OpCode.K1:
		case OpCode.KSMI:
		case OpCode.LOADKR:
		case TableOperation.GetInteger:
		case TableOperation.GetField:
		case TableOperation.Get:
		case NumericOperation.FloorDivide: case NumericOperation.Modulus: case NumericOperation.Divide:
		case OpCode.ADD:
		case OpCode.SUB:
		case OpCode.MUL:
		case OpCode.MOD:
		case OpCode.FLOORDIV:

		case NumericOperation.BitwiseAnd: case OpCode.BAND:
		case NumericOperation.BitwiseOr: case OpCode.BOR:
		case NumericOperation.BitwiseXor: case OpCode.BXOR:
		case NumericOperation.ShiftLeft: case OpCode.SHL:
		case NumericOperation.ShiftRight: case OpCode.SHR:
		case NumericOperation.Negate:


		case NumericOperation.BitwiseNot: case OpCode.BNOT:
		case CallOperation.ReadCapture:
		case OpCode.LOAD_MEM:
		case MemoryOperation.ReadPair:
		case OpCode.LOAD_MEM_D:
		case CallOperation.ReadCallable: case CallOperation.ReadLink:
		case CallOperation.ArgumentCount:
		case OpCode.MFC0:
			closures.delete(instruction.a);
			return;
		case OpCode.SVC:
			clearRegisterRange(closures, instruction.a, instruction.b);
			return;
		case OpCode.JREG:
			if (instruction.c !== 0) closures.delete(instruction.b);
			return;
		default:
			if (IR_WRITES_A[instruction.op]) closures.delete(instruction.a);
			return;
	}
};

const computeClosureInForInlining = (
	instructions: Instruction[],
	context: OptimizationContext,
): {
	blocks: Block[];
	inMaps: Array<Map<number, number>>;
	callLiveOut: Map<number, Uint8Array>;
	openUpvaluesIn: Uint8Array[];
	loopDepth: Uint16Array;
} => {
	const blocks = buildBasicBlocks(instructions);
	const graph = buildBlockGraph(instructions, blocks);
	const { predecessors } = graph;
	const blockCount = blocks.length;
	const inMaps: Array<Map<number, number>> = new Array(blockCount);
	const outMaps: Array<Map<number, number>> = new Array(blockCount);
	const outInitialized = new Uint8Array(blockCount);
	const callIndices: number[] = [];
	for (let index = 0; index < instructions.length; index += 1) {
		if (instructions[index].op === CallOperation.Call) {
			callIndices.push(index);
		}
	}
	const maxRegister = computeMaxRegister(instructions);
	const callLiveOutSets = computeInstructionLivenessAt(
		instructions,
		maxRegister,
		callIndices,
		context.getClosureUpvalues,
		'out',
	);
	const openUpvaluesIn = computeBlockOpenUpvaluesIn(
		instructions,
		blocks,
		graph,
		maxRegister,
		context.getClosureUpvalues,
	);
	const callLiveOut = new Map<number, Uint8Array>();
	for (let index = 0; index < callIndices.length; index += 1) {
		callLiveOut.set(callIndices[index], callLiveOutSets[index]);
	}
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
	return {
		blocks,
		inMaps,
		callLiveOut,
		openUpvaluesIn,
		loopDepth: computeInlineLoopDepth(instructions),
	};
};

const inlineFrameFitsCaller = (
	call: Instruction,
	callee: InlineCallee,
	liveOut: Uint8Array,
	openUpvalues: Uint8Array,
): boolean => {
	const frameEnd = call.a + callee.meta.maxStack;
	if (frameEnd > MAX_EXT_REGISTER_A + 1) {
		return false;
	}
	for (let register = call.a + decodeValueCount(call.c, 0); register < frameEnd && register < liveOut.length; register += 1) {
		if (liveOut[register] !== 0 || openUpvalues[register] !== 0) {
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
	const mapRegister = (register: number): number => callBase + register;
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

	const copiedParams = Math.min(argCount, callee.meta.numParams);
	for (let index = 0; index < copiedParams; index += 1) {
		appendInstruction({
			op: OpCode.MOV,
			a: mapRegister(index),
			b: callBase + 1 + index,
			c: 0,
			format: 'ABC',
			rkMask: 0,
			target: null,
			inlineCallSites: inlinePrefix,
		}, calleeEntryRange);
	}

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
		if (instruction.op === CallOperation.Return) {
			const statementRange = instruction.statementRange === undefined
				? undefined
				: duplicateStatementRange(instruction.statementRange, statementRanges);
			const resumeRange = instruction.resumeRange === undefined
				? undefined
				: duplicateStatementRange(instruction.resumeRange, statementRanges);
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
					resumeRange,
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
					resumeRange,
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
				resumeRange,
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
			case NumericOperation.Negate: case ValueOperation.FromPayload: case OpCode.FNEG: case OpCode.ITOF: case OpCode.FTOI:


			case NumericOperation.BitwiseNot: case OpCode.BNOT:
				mapped.a = mapRegister(mapped.a);
				mapped.b = mapRegister(mapped.b);
				break;
			case OpCode.KNIL:
			case OpCode.KFALSE:
			case OpCode.KTRUE:
			case OpCode.K0:
			case OpCode.K1:
			case OpCode.KSMI:
			case OpCode.LOADK:
			case TableOperation.GetInteger:
			case TableOperation.GetField:
			case OpCode.MFC0:
				mapped.a = mapRegister(mapped.a);
				if (mapped.op === TableOperation.GetInteger || mapped.op === TableOperation.GetField) {
					mapped.b = mapRegister(mapped.b);
				}
				break;
			case MemoryOperation.CopyPair:
			case MemoryOperation.ReadPair:
			case OpCode.LOAD_MEM_D:
				mapped.a = mapRegister(mapped.a);
				mapped.b = mapRegister(mapped.b);
				break;
			case OpCode.LOADNIL:
				mapped.a = mapRegister(mapped.a);
				break;
			case TableOperation.Get:
				mapped.a = mapRegister(mapped.a);
				mapped.b = mapRegister(mapped.b);
				mapped.c = remapRkOperand(mapped.c);
				break;
			case TableOperation.Set:
				mapped.a = mapRegister(mapped.a);
				mapped.b = remapRkOperand(mapped.b);
				mapped.c = remapRkOperand(mapped.c);
				break;
			case TableOperation.SetInteger:
			case TableOperation.SetField:
				mapped.a = mapRegister(mapped.a);
				mapped.c = remapRkOperand(mapped.c);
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
				mapped.a = mapRegister(mapped.a);
				mapped.b = remapRkOperand(mapped.b);
				mapped.c = remapRkOperand(mapped.c);
				break;
			case NumericOperation.Equal:
			case NumericOperation.Less:
			case NumericOperation.LessEqual:
			case OpCode.FEQ: case OpCode.FLT: case OpCode.FLE:
			case OpCode.IEQ: case OpCode.ILT: case OpCode.ILE: case OpCode.LTU: case OpCode.LEU:
				mapped.b = remapRkOperand(mapped.b);
				mapped.c = remapRkOperand(mapped.c);
				break;

			case OpCode.MTC0:
				mapped.a = mapRegister(mapped.a);
				break;
			case OpCode.STORE_MEM_D:
				mapped.a = mapRegister(mapped.a);
				mapped.b = mapRegister(mapped.b);
				break;
			case OpCode.STORE_MEM_WORDS_D:
				mapped.a = mapRegister(mapped.a);
				mapped.b = mapRegister(mapped.b);
				break;
			case OpCode.JMP:
				if (mapped.a !== 0) return null;
				break;
			case CallOperation.ReadCapture: {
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
			case CallOperation.WriteCapture: {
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
			case CallOperation.Varargs:
			case OpCode.JAL:
			case CallOperation.Return:
			case OpCode.RFE:
				return null;
			case CallOperation.Call:
			case OpCode.SVC:
				mapped.a = mapRegister(mapped.a);
				break;
			case OpCode.LOAD_MEM:
				mapped.a = mapRegister(mapped.a);
				mapped.b = remapRkOperand(mapped.b);
				break;
			case OpCode.STORE_MEM:
				mapped.a = mapRegister(mapped.a);
				mapped.b = remapRkOperand(mapped.b);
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
	if (callee.outerBindings.length !== 0) {
		expansion.inlineOuterBindings = callee.outerBindings.map(slot => ({
			declarationIndex: slot.declarationIndex,
			location: slot.location === null ? null
				: slot.location.inStack ? { inStack: true, index: mapRegister(slot.location.index) }
					: { ...callee.meta.upvalueDescs[slot.location.index] },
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
			const remapInlineTarget = (target: number) => localStart + target;
			for (let j = 0; j < expansionCount; j += 1) {
				const instruction = cloneInstruction(expansion.instructions[j]);
				rewriteBranchTargets(instruction, remapInlineTarget);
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
	const remapTarget = (target: number) => indexMap[target];

	for (let i = 0; i < nextCount; i += 1) {
		const sourceIndex = origin[i];
		if (sourceIndex < 0) {
			continue;
		}
		const instruction = nextInstructions[i];
		rewriteBranchTargets(instruction, remapTarget);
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
	const inlineOuterBindings: OuterBindingDebug[] = [];
	const calleeCache = new Map<number, InlineCallee | null>();
	const getInlineCallee = (protoIndex: number): InlineCallee | null => {
		const cached = calleeCache.get(protoIndex);
		if (cached !== undefined) {
			return cached;
		}
		const instructionSet = context.getProtoInstructionSet(protoIndex);
		if (!instructionSet || instructionSet.reserveWindow) {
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
			if (instruction.op === CallOperation.Return) {
				if (instruction.b === 0 || instruction.c === ReturnSource.ExtraArguments) {
					calleeCache.set(protoIndex, null);
					return null;
				}
				hasReturn = true;
				continue;
			}
			// These instructions expose the physical frame or its resumable PC.
			if (instruction.op === OpCode.JAL
				|| instruction.op === OpCode.JREG
				|| instruction.op === CallOperation.Varargs
				|| instruction.op === CallOperation.ArgumentCount
				|| instruction.boundFunctionProto !== undefined
				|| instruction.unknownFunctionBinding
				|| instruction.op === CallOperation.ReadCallable || instruction.op === CallOperation.ReadLink
				|| instruction.op === OpCode.HALT
				|| (instruction.op === OpCode.SVC && !instruction.inlineSupervisorWindow)
				|| instruction.op === OpCode.RFE) {
				calleeCache.set(protoIndex, null);
				return null;
			}
			if (instruction.op === CallOperation.Call && (instruction.b === 0 || instruction.c === 0)) {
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
			localSlots: instructionSet.virtualFrame.localSlots,
			outerBindings: instructionSet.virtualFrame.outerBindings,
			meta: { ...meta, maxStack: instructionSet.virtualFrame.maxStack },
			set: instructionSet,
		};
		calleeCache.set(protoIndex, callee);
		return callee;
	};

	let current = set;
	let inlinedCalls = 0;
	while (inlinedCalls < MAX_INLINE_CALLS_PER_FUNCTION && current.instructions.length < maxCount) {
		const { instructions, ranges } = current;
		const analysis = computeClosureInForInlining(instructions, context);
		let inlined = false;
		for (let blockIndex = 0; blockIndex < analysis.blocks.length; blockIndex += 1) {
			const block = analysis.blocks[blockIndex];
			const closures = new Map(analysis.inMaps[blockIndex]);
			const openUpvalues = analysis.openUpvaluesIn[blockIndex].slice();
			for (let index = block.start; index < block.end; index += 1) {
				const instruction = instructions[index];
				if (instruction.op === CallOperation.Call && !instruction.retainCall && instruction.softwareCall === undefined && instruction.b > 0 && instruction.c > 0) {
					const closureProtoIndex = closures.get(instruction.a);
					const protoIndex = instruction.callProtoIndex ?? closureProtoIndex;
					if (protoIndex !== undefined) {
						const callee = getInlineCallee(protoIndex);
						const callRange = ranges[index];
						const inlineCallSites = instruction.inlineCallSites ?? ROOT_INLINE_CALL_SITES;
						// A linked proto identifies the code, not the closure instance that owns its upvalues.
						if (callee
							&& callRange !== null
							&& callee.functionId !== context.currentFunctionId
							&& !inlineCallChainContainsFunction(inlineCallSites, callee.functionId)
							&& (closureProtoIndex === protoIndex || callee.meta.upvalueDescs.length === 0)
							&& callee.set.instructions.length <= (analysis.loopDepth[index] === 0
								? MAX_INLINE_CALLEE_INSTRUCTIONS
								: MAX_INLINE_LOOP_CALLEE_INSTRUCTIONS)
							&& inlineFrameFitsCaller(
								instruction,
								callee,
								analysis.callLiveOut.get(index)!,
								openUpvalues,
							)) {
							const expansion = buildInlineExpansion(instruction, callRange, callee);
							if (expansion) {
								const nextCount = instructions.length - 1 + expansion.instructions.length;
								if (nextCount <= maxCount) {
									current = inlineCallAtIndex(current, index, expansion);
									if (expansion.inlineLocalSlots !== undefined) {
										inlineLocalSlots.push(...expansion.inlineLocalSlots);
									}
									if (expansion.inlineOuterBindings !== undefined) {
										inlineOuterBindings.push(...expansion.inlineOuterBindings);
									}
									inlinedCalls += 1;
									inlined = true;
									break;
								}
							}
						}
					}
				}
				visitInstructionOpenUpvalueRegisters(
					instruction,
					openUpvalues.length - 1,
					context.getClosureUpvalues,
					openUpvalues,
					markOpenUpvalueRegister,
				);
				applyClosureTransferForInlining(closures, instruction, context);
			}
			if (inlined) {
				break;
			}
		}
		if (!inlined) {
			break;
		}
	}
	return inlineLocalSlots.length === 0 && inlineOuterBindings.length === 0
		? current
		: { ...current, inlineLocalSlots, inlineOuterBindings };
};

const runMidLevelOptimizations = (
	set: InstructionSet,
	context: OptimizationContext,
): InstructionSet => {
	let current = simplifyCompareBool(set);
	current = propagateValues(current, context);
	current = eliminateDeadStores(current, context);
	current = cleanupControlFlow(current);
	current = foldConstants(current, context);
	current = propagateValues(current, context);
	current = eliminateDeadStores(current, context);
	current = cleanupControlFlow(current);
	current = reorderSegments(current);
	current = cleanupControlFlow(current);
	return current;
};

/** Revisit the word IR after type-directed lowering exposes payload copies,
 * constant tags and raw arithmetic. No inlining or language-level rewrite
 * runs here: call signatures and their result ordinals are already fixed. */
export function optimizeWordInstructions(
	instructions: Instruction[], ranges: Array<SourceRange | null>, context: OptimizationContext,
	incomingTypes: Uint16Array, wordAddressConstants: ReadonlySet<number>,
): InstructionSet {
	let current: InstructionSet = { instructions, ranges };
	// Register-file switches and arbitrary subroutine effects are not in the
	// logical SSA model. Keep their authored transfers intact.
	if (instructions.some(row => row.unknownFunctionBinding || replacesSupervisorContext(row)
		|| row.op === OpCode.JAL || row.op === OpCode.JREG
		|| row.op === OpCode.MOV && (row.c === ValueMoveKind.SetBase || row.c === ValueMoveKind.AddBase
			|| row.c === ValueMoveKind.WriteIndexed || row.c === ValueMoveKind.ReadIndexed))) return current;
	current = propagateValues(current, context);
	if (current.instructions.some(row => row.op === OpCode.MUL || row.op === OpCode.MOV
		&& (row.c === ValueMoveKind.Tag || row.c === ValueMoveKind.Payload))) {
		const types = inferSsaValueTypes(current.instructions, { ...context, incomingTypes, wordAddressConstants });
		for (let i = 0; i < current.instructions.length; ++i) {
			const row = current.instructions[i];
			if (row.op === OpCode.MOV) {
				const type = types.operand(i, 'b');
				if (row.c === ValueMoveKind.Tag && type !== SsaValueType.Boolean && !nullableWordReference(type) && wordValueWidth(type) !== WordValueWidth.Pair)
					replaceWithConst(row, row.a, integerConstant(wordValueTag(type)), context);
				// A tag guard does not canonicalize a raw Boolean/nil payload.
				// Only Integer projection is also a language-value copy.
				else if (row.c === ValueMoveKind.Payload && type === SsaValueType.Integer) row.c = ValueMoveKind.Copy;
				continue;
			}
			if (row.op !== OpCode.MUL || row.languageArithmetic
				&& (types.operand(i, 'b') !== SsaValueType.Integer || types.operand(i, 'c') !== SsaValueType.Integer)) continue;
			for (const field of ['b', 'c'] as const) {
				if (row[field] >= 0 || !(row.rkMask & (field === 'b' ? RK_B : RK_C))) continue;
				const index = -1 - row[field];
				if (context.relocatedConstIndices.has(index)) continue;
				const factor = context.constPool[index];
				if (!factor || typeof factor !== 'object' || factor.kind !== 'integer') continue;
				const word = factor.word >>> 0;
				if (!word || (word & (word - 1)) !== 0) continue;
				const shift = context.constIndex(integerConstant(31 - Math.clz32(word)));
				if (shift > MAX_EXT_CONST) continue;
				const source = field === 'b' ? row.c : row.b;
				const sourceIsRk = (row.rkMask & (field === 'b' ? RK_C : RK_B)) !== 0;
				current.instructions[i] = { ...row, op: OpCode.SHL, b: source, c: -1 - shift,
					rkMask: (sourceIsRk ? RK_B : 0) | RK_C, languageArithmetic: undefined };
				break;
			}
		}
	}
	current = eliminateDeadStores(current, context);
	current = cleanupControlFlow(current);
	current = foldConstants(current, context);
	current = cleanupControlFlow(current);
	current = propagateValues(current, context);
	current = eliminateDeadStores(current, context);
	return cleanupControlFlow(current);
}

export const optimizeInstructions = (
	instructions: Instruction[],
	ranges: Array<SourceRange | null>,
	level: OptimizationLevel,
	context?: OptimizationContext,
): InstructionSet => {
	if (level === 0) {
		return { instructions, ranges };
	}
	let current: InstructionSet = { instructions, ranges };
	current = cleanupControlFlow(current);
	if (level >= 2) {
		if (!context) {
			throw new Error('[ProgramOptimizer] Optimization context is required for level 2+.');
		}
		current = runMidLevelOptimizations(current, context);
	}
	if (level >= 3) {
		if (!context) {
			throw new Error('[ProgramOptimizer] Optimization context is required for level 3.');
		}
		current = inlineFunctionCalls(current, context);
		const inlineLocalSlots = current.inlineLocalSlots;
		const inlineOuterBindings = current.inlineOuterBindings;
		current = cleanupControlFlow(current);
		// This SSA pipeline does not model address-taken successors yet.
		// Local control-flow, liveness, constants and register allocation do.
		if (!current.instructions.some(instruction => instruction.op === OpCode.JREG || instruction.op === OpCode.JAL))
			current = applyGlobalOptimizations(current, context);
		current = cleanupControlFlow(current);
		current = scalarReplacePrivateTables(current, context);
		current = runMidLevelOptimizations(current, context);
		if (inlineLocalSlots !== undefined) {
			current.inlineLocalSlots = inlineLocalSlots;
		}
		if (inlineOuterBindings !== undefined) {
			current.inlineOuterBindings = inlineOuterBindings;
		}
	}
	return current;
};
