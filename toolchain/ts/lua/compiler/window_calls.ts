import { boundedReturnCount, constantType, returnTypes, tagMask, SsaValueType, WordValueWidth, wordValueWidth } from './optimizer/value_types';
import { wordValueTag, emitDirectTuple, emitWordTuple, emitWordPayloadTuple, emitWordValuePair, emitWordValueTag, emitWordValuePayload } from './word_values';
import { inferWordHomeTypes, type WordFrame, type WordLanes } from './optimizer/word_frame';
import { planCallRootMaps, readsIncomingTuple, type CallRootMap } from './optimizer/word_roots';
import type { inferSsaValueTypes, SsaValueTypeObserver } from './optimizer/value_types';
import { visitSsaReachingValues } from './optimizer/ssa';
import type { StackMapContinuation } from './physical_branch_layout';
import { ValueOperation, MemoryOperation, TableOperation, ReturnSource, CallOperation, decodeValueCount } from './ir_opcode';
import { IndirectCallEmitter } from './indirect_calls';
import { ValueTag } from '../../../../machine/ts/spec/blua32/value_tag';
import { BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_STACK_MAP_SAVED_BASIS, BLUA32_STACK_MAP_PAIR_BIT } from '../../../../machine/ts/spec/blua32/image_format';
import { MemoryAccessKind } from '../../../../machine/ts/spec/blua32/memory_access_kind';
import { CLOSURE_CAPTURE_WORDS, CLOSURE_CODE_ADDRESS } from '../../firmware/stock_closure';
import { WordCallRegister as R, tupleCallScratch } from './call_abi';
import { MAX_DISPLACED_MEMORY_WORD_OFFSET, MAX_EXT_REGISTER_A, RegisterJumpMode, ValueMoveKind } from '../../../../machine/ts/spec/blua32/instruction_format';
import { OpCode, OPCODE_WRITES_REGISTER_A } from '../../../../machine/ts/spec/blua32/opcode';
import { stronglyConnectedComponents, type StronglyConnectedNode } from '../../collections/strongly_connected_components';
import { isJump, isSkipInstruction, rewriteBranchTargets, visitBranchTargets } from './control_flow';
import type { Instruction } from './optimizer';
import type { ClosureUpvalueResolver } from './optimizer/liveness';
import type { ProgramConstant, ProgramFunctionSymbol, Proto } from './program';
import type { ProgramCodeFunctionTarget, ProgramConstValueReloc } from './program_object';
import { MAX_ABX_REGISTER_A } from './wide_integer';
import { controlInstruction } from './window_instructions';
import { capturedCallHomes, createCallTargetProof } from './window_call_targets';
import { lowerWindowVararg, windowVarargRange, WINDOW_VARARG_SCRATCH_WORDS } from './window_varargs';
import { placeInstructionRegisters } from './optimizer/frame_slots';
import { windowOperandFrontiers, type WindowOperandPlan } from './window_operands';
import { emitOpenTupleEnd, type OpenTupleEnd } from './open_tuple';
import { simplifyPhysicalControlFlow, type PhysicalSkipGuard } from './physical_control_flow';

/** Emission facts own no SSA graph; frame planning can release each analysis. */
type WordActivation = {
	frame: WordFrame; tupleLive: Uint8Array | null; inlineExtras: number | undefined; recordEnd: number;
	operandTypes: Uint16Array; reachable: Uint8Array; rootMaps: ReadonlyMap<number, CallRootMap>;
	/** Per-instruction demand for a scalar definition's software tag. */
	tagWrites?: Uint8Array;
};

type Body = { borrowedTypes: () => ReturnType<typeof inferSsaValueTypes>; borrowedDebug: (analysis: ReturnType<typeof inferSsaValueTypes>, lanes: WordLanes) => void; reserveWindow?: boolean; hardware: boolean; id: string; constants: readonly ProgramConstant[]; relocationBySlot: ReadonlyMap<number, ProgramConstValueReloc>; linkValueTagSlot: (reloc: Extract<ProgramConstValueReloc, { kind: 'link_value' }>) => number; proto: Proto; instructions: readonly Instruction[] };
type CallSite = { caller: number; instruction: number; producer: number; targets: readonly number[]; targetLive: readonly number[];
	tailDefinition: number };
type ResultRange = { min: number; max: number };
type BodyReturns = ResultRange & {
	forwarded: number[]; suffixes: Map<number, number>; readsArgumentCount: boolean; variadic: boolean; hasOpenVararg: boolean;
};
type WindowValues = { inputs: WordLanes; results: WordLanes };
type BorrowedValues = WindowValues & { roots: ReadonlyMap<number, CallRootMap>; callInputs: ReadonlyMap<number, WordLanes> };
type WindowLayout = ResultRange & {
	width: number; sealed: boolean; bias: number; parameters: number; extras: ResultRange; scratch: number;
	argumentCountSlot: number; argumentCount: number; discardResults: boolean; publishesCount: boolean; placement: number;
	/** Absent only for a declared firmware word contract. Private windows
	 * transport these language scalar types in their dense word lanes. */
	values?: WindowValues;
};
type WindowCall = { callee: WindowLayout; supplied: ResultRange; directTarget?: number };
type WindowCallSite = WindowCall & {
	targets: readonly number[]; targetLive: readonly number[];
	biosTarget?: ProgramFunctionSymbol & { width: number };
	biosSymbol?: ProgramCodeFunctionTarget;
};
type CallEdge = { targets: readonly WindowCandidate[]; site: CallSite };
type TailTransfer = { definition: number; target: number; parameters: number; directArguments?: boolean };
type WindowCandidate = StronglyConnectedNode<WindowCandidate> & {
	protoIndex: number;
	returns: BodyReturns;
	dependencies: WindowCandidate[];
	complete: boolean;
	tailTransfers?: Map<number, TailTransfer>;
};

export type WindowBodyLowering = {
	extraLaneInstruction?: Instruction;
	reserveWindowInstruction?: Instruction;
	instructions: Instruction[];
	stackMapContinuations?: readonly StackMapContinuation[];
	origins: number[];
	starts: number[];
	maxStack: number;
	registerBias: number;
	softwareEntry: boolean;
	softwareCalls: readonly {
		origin: number; start: number; jump: number; end: number; baseDelta: number;
		targets: readonly number[]; targetLive: readonly number[];
		biosTarget?: WindowCallSite['biosTarget'];
	}[];
	linkSlots: readonly { instruction: number; slot: number }[];
};

export type WindowCallLowering = {
	entries: ReadonlySet<number>;
	bodies: ReadonlyMap<number, WindowBodyLowering>;
	transfers: readonly { name: string; instructions: Instruction[]; width: number }[];
};

/** A compact window keeps one physical word per logical ordinal, including
 * nil. Its scalar types describe the encoding; they are not Integer tags. */
function scalarWindowLanes(types: Uint16Array, first = 0): WordLanes {
	return { bases: Uint32Array.from(types, (_, i) => first + i),
		widths: new Uint8Array(types.length).fill(WordValueWidth.Single), homeTypes: types };
}

function sameLaneTypes(left: WordLanes, right: WordLanes, count = left.homeTypes.length): boolean {
	if (count > left.homeTypes.length || count > right.homeTypes.length) return false;
	for (let i = 0; i < count; ++i) if (left.homeTypes[i] !== right.homeTypes[i]) return false;
	return true;
}

function sameWindowResults(left: WindowLayout, right: WindowLayout): boolean {
	return left.values === undefined || right.values === undefined ? left.values === right.values
		: sameLaneTypes(left.values.results, right.values.results, left.max);
}

/** Certify the scalar value contract independently of whether the body uses
 * tag/payload projections. A pair, open tuple, or ambiguous root needs the
 * ordinary word activation rather than an untyped borrowed view. */
function proveBorrowedValues(body: Body, analysis: ReturnType<typeof inferSsaValueTypes>, resolveClosure: ClosureUpvalueResolver): BorrowedValues | undefined {
	const rows = body.instructions, entry = analysis.ssa?.initialValues;
	if (!entry || rows.some(row => row.op === CallOperation.Varargs || row.op === CallOperation.Call && row.b === 0)) return;
	const count = boundedReturnCount(rows, 'maximum');
	if (count === undefined) return;
	const formals = Uint16Array.from({ length: body.proto.numParams }, (_, i) => {
		const id = entry[i];
		return id === undefined || id < 0 ? SsaValueType.Any : analysis.types[id];
	});
	const results = returnTypes(rows, analysis, count);
	const scalar = (type: SsaValueType) => type !== SsaValueType.Unreached && wordValueWidth(type) !== WordValueWidth.Pair;
	if (!formals.every(scalar) || !results.every(scalar)) return;
	const callInputs = new Map<number, WordLanes>();
	const points: number[] = [];
	let scalarInputs = true;
	visitSsaReachingValues(analysis.ssa, (i, current) => {
		if (!scalarInputs) return;
		const row = rows[i];
		if (row.op === CallOperation.Call) {
			const types = Uint16Array.from({ length: decodeValueCount(row.b, 0) }, (_, n) => {
				const id = current[row.a + 1 + n];
				return id === undefined || id < 0 ? SsaValueType.Any : analysis.useType(i, id);
			});
			if (!types.every(scalar)) { scalarInputs = false; return; }
			callInputs.set(i, scalarWindowLanes(types, row.a + 1));
		}
		if (row.op === CallOperation.Call || row.op === OpCode.SVC) points.push(i);
	});
	if (!scalarInputs) return;
	points.sort((left, right) => left - right);
	const home = inferWordHomeTypes(rows, analysis, body.proto.maxStack, body.proto.numParams, resolveClosure, formals);
	const lanes = scalarWindowLanes(home);
	const roots = planCallRootMaps(rows, lanes, analysis, resolveClosure, points, null, false);
	for (const map of roots.values()) if (map.roots.some(root => (root & BLUA32_STACK_MAP_PAIR_BIT) !== 0)) return;
	body.borrowedDebug(analysis, lanes);
	return { inputs: scalarWindowLanes(formals, 1), results: scalarWindowLanes(results), roots, callInputs };
}

/** A fixed open producer may have written pairs beyond the static homes. */
function windowArgumentLanes(frame: WordLanes, first: number, count: number, suffix: number): WordLanes {
	const bases = new Uint32Array(count), widths = new Uint8Array(count), homeTypes = new Uint16Array(count);
	for (let n = 0; n < count; ++n) {
		const slot = first + n, open = slot >= suffix;
		bases[n] = open ? frame.bases[suffix] + 2 * (slot - suffix) : frame.bases[slot];
		widths[n] = open ? WordValueWidth.Pair : frame.widths[slot];
		homeTypes[n] = open ? SsaValueType.Any : frame.homeTypes[slot];
	}
	return { bases, widths, homeTypes };
}

function boundedBodyReturns({ proto, instructions }: Body): BodyReturns | undefined {
	if (proto.upvalueDescs.length !== 0 || !proto.staticClosure || proto.maxStack > MAX_EXT_REGISTER_A) return;
	const forwarded: number[] = [];
	const suffixes = new Map<number, number>();
	let readsArgumentCount = false, variadic = false, hasOpenVararg = false;
	let min = Infinity, max = -1;
	for (let i = 0; i < instructions.length; ++i) {
		const instruction = instructions[i];
		// Opening cells addresses the issuing language frame, not an outlined
		// software window whose enclosing frame would belong to its caller.
		if (instruction.boundFunctionProto !== undefined || instruction.unknownFunctionBinding || instruction.softwareResultTag !== undefined
			|| instruction.op === MemoryOperation.ReadPair || instruction.op === ValueOperation.FromPayload || instruction.op === ValueOperation.FromWords) return;
		// The borrowed view reserves R0 for the first result, rebasing the
		// original registers by one. An ABx register must still encode.
		if (instruction.format !== 'ABC' && instruction.a >= MAX_ABX_REGISTER_A) return;
		switch (instruction.op) {
			case CallOperation.Return: {
				const previous = instructions[i - 1];
				if (i > 0 && isSkipInstruction(previous)) return;
				if (instruction.c === ReturnSource.ExtraArguments) {
					if (!proto.isVararg || instruction.b !== 0 || previous === undefined || previous.a !== instruction.a) return;
					const skip = previous.op === OpCode.K0 ? 0 : previous.op === OpCode.K1 ? 1
						: previous.op === OpCode.KSMI ? previous.b >>> 0 : -1;
					if (skip === -1) return;
					suffixes.set(i, skip);
					break;
				}
				if (instruction.c !== ReturnSource.Registers) return;
				if (instruction.b === 0) {
					if (previous === undefined || previous.a < instruction.a
						|| !((previous.op === CallOperation.Call && previous.c === 0) || (previous.op === CallOperation.Varargs && previous.b === 0))) return;
					forwarded.push(i);
				} else {
					const count = decodeValueCount(instruction.b, 0);
					min = Math.min(min, count);
					max = Math.max(max, count);
				}
				break;
			}
			case OpCode.JMP:
				if (instruction.a !== 0) return;
				break;
			case CallOperation.Varargs:
				if (!proto.isVararg || instruction.b === 1 || (i > 0 && isSkipInstruction(instructions[i - 1]))) return;
				if (instruction.b === 0) {
					const next = instructions[i + 1];
					if (next?.b !== 0 || !((next.op === CallOperation.Return && next.c === ReturnSource.Registers && next.a <= instruction.a)
						|| (next.op === CallOperation.Call && next.a < instruction.a))) return;
				}
				variadic = true;
				if (instruction.b === 0) hasOpenVararg = true;
				break;
			case CallOperation.ArgumentCount:
				readsArgumentCount = true;
				break;
			// MFC0 and MTC0 access control latches. Neither changes the active
			// basis or backing; only exception entry and RFE select a backing.
			case OpCode.SVC:
				// Explicit operand-only faults and resumable signals are
				// independent of the issuing language frame.
				if (!instruction.inlineSupervisorWindow) return;
				break;
			// These operations observe or may suspend/resume a language activation.
			case CallOperation.ReadCapture: case CallOperation.WriteCapture: case OpCode.JAL: case OpCode.JREG:
			case OpCode.RFE:
			case TableOperation.Get: case TableOperation.GetInteger: case TableOperation.GetField:
			case TableOperation.Set: case TableOperation.SetInteger: case TableOperation.SetField:

				return;
			default:
				break;
		}
	}
	if (forwarded.length !== 0 || suffixes.size !== 0) {
		// A variable return must observe its adjacent producer, not arbitrary
		// incoming register state from a different edge.
		const targets = new Set<number>();
		for (const instruction of instructions) visitBranchTargets(instruction, target => targets.add(target));
		if (forwarded.some(pc => targets.has(pc))) return;
		for (const pc of suffixes.keys()) if (targets.has(pc)) return;
	} else if (max === -1) {
		// A body with no returning edge never publishes a result tuple.
		min = max = 0;
	}
	return { min, max, forwarded, suffixes, readsArgumentCount, variadic, hasOpenVararg };
}


function callWindowEnd(base: number, wanted: number, call: WindowCall): number {
	const { callee, supplied } = call;
	const count = callee.argumentCountSlot;
	const countEnd = count === 0 ? 0 : count + 1 + +(supplied.min !== supplied.max && supplied.max + 1 === count);
	return base + Math.max(callee.width, callee.max, wanted, countEnd);
}

function windowFitsAt(base: number, wanted: number, call: WindowCall): boolean {
	const { callee, supplied } = call;
	if (callWindowEnd(base, wanted, call) > MAX_EXT_REGISTER_A + 1) return false;
	const count = callee.argumentCountSlot;
	if (count !== 0 && base + count + +(supplied.min !== supplied.max && supplied.max + 1 === count) > MAX_ABX_REGISTER_A) return false;
	return base + (wanted === -1 ? callee.max : wanted) <= MAX_EXT_REGISTER_A;
}

const FORWARD_CONTROL_WORDS = 6;

function fixedReturnLink(entry: WindowLayout, sourceEnd: number, count: number): number {
	const published = entry.sealed ? entry.max : count;
	return published !== 0 ? Math.max(sourceEnd, published + +entry.publishesCount) : 0;
}

function lowerOpenReturn(instructions: Instruction[], origin: Instruction, sourceEnd: number, entry: WindowLayout,
	linkSlots: WindowBodyLowering['linkSlots'][number][], openEnd: OpenTupleEnd | undefined): void {
	// The child's bounded suffix is initialized even when its actual result
	// is shorter. Materializing an index past the open end must not expose stale tags.
	const end = Math.max(sourceEnd, entry.sealed ? entry.max : 0);
	const index = end + 1, count = end + 2, one = end + 3, link = end + 4, value = end + 5;
	emitOpenTupleEnd(instructions, origin, sourceEnd, openEnd);
	if (end !== sourceEnd) {
		if (end !== sourceEnd + 1)
			instructions.push(controlInstruction(origin, OpCode.LOADNIL, sourceEnd + 1, end - sourceEnd - 1));
		instructions.push(controlInstruction(origin, OpCode.MOV, end, sourceEnd));
	}
	instructions.push(controlInstruction(origin, OpCode.KSMI, index, origin.a + entry.bias));
	instructions.push(controlInstruction(origin, OpCode.K0, count, 0));
	instructions.push(controlInstruction(origin, OpCode.K1, one, 0));
	instructions.push(controlInstruction(origin, OpCode.MOV, link, 0));
	linkSlots.push({ instruction: instructions.length, slot: link });

	const loop = instructions.length;
	instructions.push(controlInstruction(origin, OpCode.ILT, 0, index, end));
	const exit = { ...controlInstruction(origin, OpCode.JMP, 0, 0), target: 0 };
	instructions.push(exit);
	instructions.push(controlInstruction(origin, OpCode.MOV, value, index, ValueMoveKind.ReadIndexed));
	instructions.push(controlInstruction(origin, OpCode.MOV, count, value, ValueMoveKind.WriteIndexed));
	instructions.push(controlInstruction(origin, OpCode.ADD, index, index, one));
	instructions.push(controlInstruction(origin, OpCode.ADD, count, count, one));
	instructions.push({ ...exit, target: loop });
	exit.target = instructions.length;

	if (entry.sealed) {
		instructions.push(controlInstruction(origin, OpCode.MOV, index, count));
		instructions.push(controlInstruction(origin, OpCode.KSMI, end, entry.max));
		instructions.push(controlInstruction(origin, OpCode.KNIL, value, 0));
		const clear = instructions.length;
		instructions.push(controlInstruction(origin, OpCode.ILT, 0, index, end));
		const done = { ...exit, target: 0 };
		instructions.push(done);
		instructions.push(controlInstruction(origin, OpCode.MOV, index, value, ValueMoveKind.WriteIndexed));
		instructions.push(controlInstruction(origin, OpCode.ADD, index, index, one));
		instructions.push({ ...exit, target: clear });
		done.target = instructions.length;
	}
	if (entry.publishesCount) instructions.push(controlInstruction(origin, OpCode.MOV, entry.max, count));
	instructions.push(controlInstruction(origin, OpCode.JREG, link, 0, RegisterJumpMode.Jump));
	linkSlots.push({ instruction: instructions.length, slot: 0 });
}

function prepareWindowCall(instructions: Instruction[], origin: Instruction, base: number, call: WindowCallSite,
	openEnd?: OpenTupleEnd): number {
	const { callee, supplied } = call;
	let initialized = base + supplied.max + 1;
	const formals = base + callee.bias;
	if (callee.argumentCountSlot !== 0) {
		const count = base + callee.argumentCountSlot;
		if (supplied.min === supplied.max) {
			if (initialized < count) instructions.push(controlInstruction(origin, OpCode.LOADNIL, initialized, count - initialized));
			instructions.push(controlInstruction(origin, OpCode.KSMI, count, supplied.max));
			initialized = count + 1;
		} else {
			// The open producer sealed this site's argument prefix. Read its
			// end before nil padding or formal copies reuse the scratch lanes.
			const sample = initialized;
			const subtract = sample === count ? count + 1 : count;
			emitOpenTupleEnd(instructions, origin, sample, openEnd);
			if (sample + 1 < subtract)
				instructions.push(controlInstruction(origin, OpCode.LOADNIL, sample + 1, subtract - sample - 1));
			instructions.push(controlInstruction(origin, OpCode.KSMI, subtract, base + 1));
			instructions.push(controlInstruction(origin, OpCode.SUB, count, sample, subtract));
			if (sample !== count) instructions.push(controlInstruction(origin, OpCode.KNIL, sample, 0));
			initialized = subtract + 1;
		}
	}
	const prefixEnd = callee.bias === 1 ? formals + callee.parameters : formals;
	if (initialized < prefixEnd) instructions.push(controlInstruction(origin, OpCode.LOADNIL, initialized, prefixEnd - initialized));
	if (callee.bias !== 1) {
		const copied = Math.min(supplied.max, callee.parameters);
		for (let formal = 0; formal < copied; ++formal)
			instructions.push(controlInstruction(origin, OpCode.MOV, formals + formal, base + 1 + formal));
		if (copied < callee.parameters)
			instructions.push(controlInstruction(origin, OpCode.LOADNIL, formals + copied, callee.parameters - copied));
	}
	const displacement = base - callee.placement;
	if (displacement !== 0) instructions.push(controlInstruction(origin, OpCode.MOV, 0, displacement, ValueMoveKind.AddBase));
	if (call.biosSymbol !== undefined) instructions.push({
		...controlInstruction(origin, OpCode.LOADK, 0, 0), symbolicReloc: call.biosSymbol,
	});
	const jump = instructions.length;
	if (call.directTarget === undefined)
		instructions.push(controlInstruction(origin, OpCode.JREG, 0, 0, RegisterJumpMode.Link));
	else instructions.push({ ...controlInstruction(origin, OpCode.JAL, callee.placement, 0), jumpProtoIndex: call.directTarget });
	return jump;
}

/** Can this already-evaluated, noninterleaved argument suffix write the
 * incoming formal lanes directly, without killing a later argument input? */
function canPlaceTailArguments(instructions: readonly Instruction[], site: CallSite, parameters: number): boolean {
	const call = instructions[site.instruction];
	if (call.b !== parameters + 1 || call.a < parameters || site.instruction - parameters <= site.tailDefinition) return false;
	const origin = instructions[site.tailDefinition];
	const overwritten = new Set<number>();
	for (let formal = 0; formal < parameters; ++formal) {
		const producer = instructions[site.instruction - parameters + formal];
		// Neither an independently resumable point nor a statement boundary
		// can see an earlier argument overwrite its original formal slot.
		if (producer.a !== call.a + 1 + formal || producer.resumeId !== undefined
			|| (producer.resumeRange !== undefined && producer.resumeRange !== origin.resumeRange)
			|| (producer.statementRange !== undefined && producer.statementRange !== origin.statementRange)) return false;
		switch (producer.op) {
			case OpCode.MOV:
				if (producer.c !== ValueMoveKind.Copy || producer.b >= call.a || overwritten.has(producer.b)) return false;
				if (producer.b === formal) continue;
				break;
			case OpCode.KNIL: case OpCode.KFALSE: case OpCode.KTRUE: case OpCode.K0: case OpCode.K1: case OpCode.KSMI:
				break;
			default:
				return false;
		}
		overwritten.add(formal);
	}
	return true;
}

function importedSoftwareCall(target: ProgramCodeFunctionTarget, imported: ProgramFunctionSymbol,
	parameters: number): WindowCallSite {
	const results = imported.softwareResults!, width = imported.softwareWidth!;
	return {
		callee: { min: results, max: results, parameters, width, bias: 1, placement: 0, extras: { min: 0, max: 0 },
			scratch: 0, argumentCountSlot: 0, argumentCount: parameters, publishesCount: false,
			sealed: false, discardResults: false },
		supplied: { min: parameters, max: parameters }, targets: [], targetLive: [],
		biosTarget: { path: imported.path, exportPathKey: imported.exportPathKey, width }, biosSymbol: target,
	};
}



// Fixed-base guest jumps share the caller's backing. Compose their extents
// after every body has been lowered, independently of declaration order.
type CallExtent = StronglyConnectedNode<CallExtent> & {
	proto: number; dependencies: CallExtent[]; offsets: number[];
};

function lowerWindowBody(body: Body, borrowedTypes: Uint16Array | undefined, borrowed: BorrowedValues | undefined, functionTag: (target: ProgramCodeFunctionTarget) => ValueTag, activation: WordActivation | undefined, minimumSupplied: number, directFrames: ReadonlyMap<number, WordFrame>, protoIndex: number, functionAddressConstant: (proto: number) => number, entry: WindowLayout | undefined,
	callees: ReadonlyMap<number, WindowCallSite> | undefined, edges: ReadonlyMap<number, CallEdge> | undefined, returns: BodyReturns | undefined,
	tailTransfers: ReadonlyMap<number, TailTransfer> | undefined,
	closeScope: WindowCallSite | undefined, operands: WindowOperandPlan | undefined,
	indirect: (row: Instruction, instructions: Instruction[]) => number,
	biosTransfer: (row: Instruction, call: WindowCallSite, name: string) => void, windows: ReadonlyMap<number, WindowLayout>, extents: CallExtent[], captureRead: WindowCallSite | undefined, captureWrite: WindowCallSite | undefined, observe: SsaValueTypeObserver | undefined): WindowBodyLowering {
	const instructions: Instruction[] = [], origins: number[] = [], starts = new Array<number>(body.instructions.length + 1);
	const branches: Instruction[] = [];
	const skipGuards: PhysicalSkipGuard[] = [];
	let borrowedRoots: Map<number, number[]> | undefined;
	const dynamicCloses: number[] = [];
	const softwareCalls: WindowBodyLowering['softwareCalls'][number][] = [];
	const linkSlots: WindowBodyLowering['linkSlots'][number][] = [];
	const placement = entry?.placement ?? 0;
	const registerBias = entry === undefined || activation ? 0 : entry.bias + placement;
	const tailTargetLoads = tailTransfers === undefined ? undefined
		: new Set(Array.from(tailTransfers.values(), site => site.definition));
	let tailArgumentRegisters: Map<number, number> | undefined;
	if (tailTransfers !== undefined) for (const [pc, tail] of tailTransfers) {
		if (!tail.directArguments) continue;
		const registers = tailArgumentRegisters ??= new Map();
		for (let formal = 0; formal < tail.parameters; ++formal) registers.set(pc - tail.parameters + formal, formal);
	}
	const scratch = activation?.frame.scratch ?? tupleCallScratch;
	const generalBias = activation === undefined ? 0 : scratch.firstLocal;
	let preflight: Instruction | undefined;
	if (body.reserveWindow) {
		// A self-copy preserves even noncanonical words/tags. The register
		// extent check happens before any allocator state is read or written.
		preflight = controlInstruction(body.instructions[0], OpCode.MOV, 0, 0);
		instructions.push(preflight);
		origins.push(0);
	}
	const retainsExtras = activation !== undefined && activation.tupleLive !== null;
	let extraLaneInstruction: Instruction | undefined;
	if (activation !== undefined && !body.hardware && !entry) {
		extraLaneInstruction = new IndirectCallEmitter(instructions, body.instructions[0]).enter(body.proto.numParams, retainsExtras || activation.inlineExtras !== undefined, minimumSupplied, activation.inlineExtras !== undefined);
		while (origins.length < instructions.length) origins.push(0);
	}
	if ((body.hardware || entry) && generalBias !== 0 && body.proto.numParams > 0) {
		const origin = body.instructions[0];
		for (let p = body.proto.numParams - 1; p >= 0; --p) {
			const frame = activation!.frame;
			instructions.push(controlInstruction(origin, OpCode.MOV, frame.bases[p], p + (entry?.bias ?? 0)));
			if (frame.widths[p] === WordValueWidth.Pair)
				instructions.push(controlInstruction(origin, OpCode.KSMI, frame.bases[p] + 1, ValueTag.Integer));
			while (origins.length < instructions.length) origins.push(0);
		}
	}
	// Only this consumer takes an open suffix as an indexed span. The
	// producer and consumer are adjacent: no scratch lane escapes a call.
	function borrowsOpenArgument(at: number): boolean {
		const next = body.instructions[at + 1];
		return !!activation?.tupleLive?.[at + 1] && next?.op === CallOperation.Call && decodeValueCount(next.b, -1) < 0
			&& !callees?.has(at + 1) && !tailTransfers?.has(at + 1);
	}
	function invoke(row: Instruction, base: number, destination: number, supplied: number, requested: number, logical: number, at: number, openEnd?: OpenTupleEnd) {
		const edge = edges?.get(at);
		const target = edge?.targets.length === 1 ? edge.targets[0].protoIndex : row.callProtoIndex;
		const direct = target != null && !windows.has(target);
		const emitter = new IndirectCallEmitter(instructions, row);
		const transfer = () => {
			if (direct) {
				if (supplied >= 0) {
					extents[protoIndex].dependencies.push(extents[target]);
					extents[protoIndex].offsets.push(base);
				}
				instructions.push({ ...controlInstruction(row, OpCode.JAL, R.Link, 0), jumpProtoIndex: target });
				return 0;
			}
			return indirect(row, instructions);
		};
		const formals = direct ? directFrames.get(target) : undefined;
		const results = direct && edge?.targets.length === 1 ? edge.targets[0].returns : undefined;
		const fixedResults = formals?.resultCount ?? (results && results.min === results.max && !results.forwarded.length && !results.suffixes.size
			? results.min : undefined);
		const argumentEnd = formals ? formals.formalCount === 0 ? 0
			: formals.bases[formals.formalCount - 1] + formals.widths[formals.formalCount - 1] : undefined;
		const forwardOpen = requested < 0 && formals?.scalarResult === undefined && !!activation?.tupleLive?.[at]
			&& borrowsOpenArgument(at);
		// An open request does not erase a proved result arity. Carry its
		// physical end directly to the adjacent consumer; a fixed copy
		// also keeps register-window writes statically addressable.
		const fixedOpen = requested < 0 && !activation?.tupleLive?.[at] ? fixedResults : undefined;
		const width = activation !== undefined && activation.tupleLive?.[at]
			? emitter.invokeAboveTuple(activation.frame, logical, destination, supplied, requested, transfer, functionAddressConstant(protoIndex), openEnd, formals, forwardOpen)
			: emitter.invoke(base, destination, supplied, fixedOpen ?? requested, transfer, functionAddressConstant(protoIndex), openEnd, fixedResults, argumentEnd, scratch.index, formals?.scalarResult === undefined ? undefined : { type: formals.scalarResult, frame: activation!.frame, slot: logical }, formals?.resultWire, row.directResultTypes ? { frame: activation!.frame, slot: logical } : undefined);
		maxStack = Math.max(maxStack, width);
		if (fixedOpen !== undefined) return { constant: destination + 2 * fixedOpen };
		if (forwardOpen) return { register: R.Limit, suffix: { startRegister: R.Source, home: destination } };
		return requested < 0 ? IndirectCallEmitter.openEnd : undefined;
	}
	function finish(row: Instruction, logical: Instruction, openEnd?: OpenTupleEnd) {
		if (activation !== undefined && !body.hardware && row.b !== 0 && row.c === ReturnSource.Registers) {
			const count = decodeValueCount(row.b, 0);
			const scalar = directFrames.get(protoIndex)?.scalarResult;
			if (scalar !== undefined) {
				// The arity is part of the direct signature; the count word
				// is the return lane, not an additional word of metadata.
				const frame = activation.frame, slot = logical.a;
				if (scalar === SsaValueType.Boolean && frame.widths[slot] === WordValueWidth.Pair)
					instructions.push(controlInstruction(row, OpCode.K1, scratch.word, 0),
						controlInstruction(row, OpCode.SUB, R.Count, frame.bases[slot] + 1, scratch.word));
				else if (scalar !== SsaValueType.Nil)
					instructions.push(controlInstruction(row, OpCode.MOV, R.Count, frame.bases[slot]));
				instructions.push(controlInstruction(row, OpCode.JREG, R.Link, 0));
				return;
			}
			const wire = directFrames.get(protoIndex)?.resultWire;
			if (wire) {
				maxStack = Math.max(maxStack, wire.bases[count - 1] + wire.widths[count - 1]);
				emitDirectTuple(instructions, row, activation.frame, logical.a, wire, 0, count, count, scratch.word);
				instructions.push(controlInstruction(row, OpCode.JREG, R.Link, 0));
				return;
			}
			maxStack = Math.max(maxStack, R.FirstLocal + 2 * count);
			emitWordTuple(instructions, row, activation.frame, logical.a, R.FirstLocal, count, scratch.word);
			instructions.push(controlInstruction(row, OpCode.KSMI, R.Count, count), controlInstruction(row, OpCode.JREG, R.Link, 0));
		} else if (!body.hardware) new IndirectCallEmitter(instructions, row).ret(row, openEnd);
		else {
			const halt = instructions.length;
			instructions.push(controlInstruction(row, OpCode.HALT, 0, 0), { ...controlInstruction(row, OpCode.JMP, 0, 0), target: halt });
		}
	}
	let maxStack = activation !== undefined ? activation.frame.wordCount : entry === undefined ? body.proto.maxStack + generalBias : entry.width + placement;
	if (placement !== 0) linkSlots.push({ instruction: 0, slot: placement });
	// An open producer hands its tuple end to the next instruction only.
	let openEnd: OpenTupleEnd | undefined;
	// A direct tail transfer retires this activation. Only fold the return
	// if it has no other predecessor and the callee publishes the same
	// result convention to the inherited continuation.
	const branchEntries = new Set<number>();
	if (activation) for (const row of body.instructions) visitBranchTargets(row, target => branchEntries.add(target));
	let retiredReturn = -1;
	let pairScratch: number | undefined = activation?.frame.scratch.source;
	function emitConstant(load: Instruction, width: WordValueWidth, writeTag: boolean): void {
		const { a, b, symbolicReloc } = load;
		const reloc = body.relocationBySlot.get(b);
		const constant = body.constants[b];
		if (symbolicReloc !== undefined || reloc !== undefined) {
			instructions.push(load);
			if (width !== WordValueWidth.Pair || !writeTag) return;
			if (symbolicReloc === undefined && reloc!.kind === 'link_value')
				instructions.push(controlInstruction(load, OpCode.LOADK, a + 1, body.linkValueTagSlot(reloc!)));
			else {
				const tag = symbolicReloc !== undefined ? functionTag(symbolicReloc) : reloc!.kind === 'code_function'
					? functionTag(reloc!.target) : ValueTag.Integer;
				instructions.push(controlInstruction(load, OpCode.KSMI, a + 1, tag));
			}
		} else if (constant === null || constant === false || constant === true) {
			if (width !== WordValueWidth.NoWord) instructions.push(controlInstruction(load,
				width === WordValueWidth.Single && constant === true ? OpCode.K1 : OpCode.K0, a, 0));
			if (width === WordValueWidth.Pair && writeTag) instructions.push(controlInstruction(load, OpCode.KSMI, a + 1,
				constant === null ? ValueTag.Nil : constant === true ? ValueTag.True : ValueTag.False));
		} else {
			instructions.push(load);
			if (width === WordValueWidth.Pair && writeTag)
				instructions.push(controlInstruction(load, OpCode.KSMI, a + 1, wordValueTag(constantType(constant))));
		}
	}
	for (let i = 0; i < body.instructions.length; ++i) {
		const incomingEnd = openEnd;
		openEnd = undefined;
		const instruction = generalBias ? placeInstructionRegisters(body.instructions[i], slot => activation!.frame.bases[slot]) : body.instructions[i];
		const tail = tailTransfers?.get(i), tailReturn = tailTransfers?.get(i - 1);
		const tailArgument = tailArgumentRegisters?.get(i);
		const rawBase = operands?.frontiers.get(i);
		const operandBase = rawBase === undefined ? undefined : activation === undefined ? rawBase + generalBias
			: rawBase === activation.frame.bases.length ? activation.frame.wordCount : activation.frame.bases[rawBase];
		starts[i] = instructions.length;
		if (i === retiredReturn) continue;
		const capture = instruction.op === CallOperation.ReadCapture || instruction.op === CallOperation.WriteCapture;
		let guard: PhysicalSkipGuard | undefined;
		if ((activation !== undefined || operandBase !== undefined || instruction.op < 0 || capture || instruction.op === MemoryOperation.CopyPair) && i !== 0 && isSkipInstruction(body.instructions[i - 1])) {
			// The hardware skips one instruction, not the logical operation.
			guard = { first: instructions.length, end: 0 };
			skipGuards.push(guard);
			instructions.push({ ...controlInstruction(instruction, OpCode.JMP, 0, 0), target: instructions.length + 2 });
			const skip = { ...controlInstruction(instruction, OpCode.JMP, 0, 0), target: i + 1 };
			instructions.push(skip);
			branches.push(skip);
		}
		const logical = body.instructions[i];
		const writeTag = activation?.tagWrites?.[i] !== 0;

		if (instruction.op === MemoryOperation.CopyPair) {
			if (pairScratch === undefined) {
				pairScratch = entry === undefined ? maxStack : placement + entry.width - 2;
				if (entry === undefined) maxStack += 2;
			}
			instructions.push(controlInstruction(instruction, OpCode.LOAD_PAIR, pairScratch, instruction.b + registerBias),
				controlInstruction(instruction, OpCode.STORE_PAIR, pairScratch, instruction.a + registerBias));
		} else if (capture) {
			const read = instruction.op === CallOperation.ReadCapture;
			const call = read ? captureRead : captureWrite;
			if (!call) throw new Error('Captured variables require the linked BIOS cell routines.');
			biosTransfer(instruction, call, read ? 'capture_read_transfer' : 'capture_write_transfer');
			const base = activation !== undefined ? Math.max(activation.recordEnd, operandBase!) : read ? Math.max(operandBase!, instruction.a) : operandBase!;
			const cell = base + 1;
			const offset = (CLOSURE_CAPTURE_WORDS >> 2) + instruction.b;
			if (offset <= MAX_DISPLACED_MEMORY_WORD_OFFSET) {
				instructions.push({ ...controlInstruction(instruction, OpCode.LOAD_MEM_D, cell, R.Callable, MemoryAccessKind.Word), disp: offset });
			} else {
				instructions.push(controlInstruction(instruction, OpCode.KSMI, scratch.index, offset << 2),
					controlInstruction(instruction, OpCode.MOV, cell, R.Callable),
					controlInstruction(instruction, OpCode.ADD, cell, cell, scratch.index),
					controlInstruction(instruction, OpCode.LOAD_MEM, cell, cell, MemoryAccessKind.Word));
			}
			if (!read) {
				const slot = body.instructions[i].a, frame = activation!.frame;
				emitWordValuePair(instructions, instruction, base + 2, { slot: instruction.a, width: frame.widths[slot] }, frame.homeTypes[slot], scratch.word);
			}
			const jump = prepareWindowCall(instructions, instruction, base, call);
			const displacement = base - call.callee.placement;
			if (displacement !== 0) instructions.push(controlInstruction(instruction, OpCode.MOV, 0, -displacement, ValueMoveKind.AddBase));
			if (read) {
				const frame = activation!.frame, slot = logical.a;
				const width = frame.widths[slot], selection = instruction.softwarePairSelection;
				if (selection !== undefined) {
					instructions.push(controlInstruction(instruction, OpCode.MOV, instruction.a, base + (selection >> 2)));
					if (width === WordValueWidth.Pair && writeTag)
						instructions.push(controlInstruction(instruction, OpCode.KSMI, instruction.a + 1, ValueTag.Integer));
				} else if (width === WordValueWidth.Pair) {
					emitWordValuePair(instructions, instruction, instruction.a, { slot: base, width }, SsaValueType.Any, scratch.word);
				} else if (width === WordValueWidth.Single) {
					if (frame.homeTypes[slot] === SsaValueType.Boolean)
						instructions.push(controlInstruction(instruction, OpCode.K1, scratch.word, 0),
							controlInstruction(instruction, OpCode.SUB, instruction.a, base + 1, scratch.word));
					else instructions.push(controlInstruction(instruction, OpCode.MOV, instruction.a, base));
				}
			}
			softwareCalls.push({ origin: i, start: starts[i], jump, end: instructions.length, baseDelta: displacement,
				targets: call.targets, targetLive: call.targetLive, biosTarget: call.biosTarget });
			maxStack = Math.max(maxStack, callWindowEnd(base, +read, call));
		} else if (operandBase !== undefined && instruction.op === CallOperation.Return
			&& instruction.b === 0 && instruction.c === ReturnSource.Registers) {
			// The open end belongs to the producer, not to the static register allocator.
			// Keep both its tuple and the open cells below the firmware's borrowed window.
			const close = closeScope!;
			emitOpenTupleEnd(instructions, instruction, R.OutgoingWork, incomingEnd);
			if (activation !== undefined) {
				// close_scope may suspend before RET moves even the first result.
				// Publish the complete result vector, including the part beyond
				// the statically allocated homes, in its continuation map.
				instructions.push(controlInstruction(instruction, OpCode.KSMI, R.Destination, instruction.a),
					controlInstruction(instruction, OpCode.SUB, R.Remaining, R.OutgoingWork, R.Destination),
					controlInstruction(instruction, OpCode.K1, R.One, 0),
					controlInstruction(instruction, OpCode.SHR, R.Remaining, R.Remaining, R.One));
			}
			instructions.push(controlInstruction(instruction, OpCode.KSMI, scratch.index, operandBase),
				controlInstruction(instruction, OpCode.ILT, 1, scratch.index, R.OutgoingWork),
				controlInstruction(instruction, OpCode.MOV, scratch.index, R.OutgoingWork),
				controlInstruction(instruction, OpCode.MOV, scratch.source, 0, ValueMoveKind.ReadBase),
				controlInstruction(instruction, OpCode.MOV, scratch.index, scratch.source, ValueMoveKind.WriteIndexed),
				controlInstruction(instruction, OpCode.ADD, scratch.index, scratch.index, scratch.source),
				controlInstruction(instruction, OpCode.MOV, 0, scratch.index, ValueMoveKind.SetBase),
				controlInstruction(instruction, OpCode.MOV, 2, 0));
			dynamicCloses.push(prepareWindowCall(instructions, instruction, 1, close) + 1);
			instructions.push(controlInstruction(instruction, OpCode.MOV, 0, -1, ValueMoveKind.AddBase),
				controlInstruction(instruction, OpCode.MOV, 0, 0, ValueMoveKind.SetBase));
			finish(instruction, body.instructions[i], { register: R.OutgoingWork });
			maxStack = Math.max(maxStack, operandBase + 1 + close.callee.width);
		} else if (operandBase !== undefined && (instruction.op === OpCode.JMP || instruction.op === CallOperation.Return)) {
			const call = closeScope!;
			if (!windowFitsAt(operandBase, 0, call)) throw new Error('Capture close has no encodable BIOS call window.');
			const start = instructions.length;
			const first = instruction.op === OpCode.JMP ? instruction.a - 1 : generalBias;
			instructions.push(controlInstruction(instruction, OpCode.MOV, operandBase + 1, 0, ValueMoveKind.ReadBase),
				controlInstruction(instruction, OpCode.KSMI, operandBase, first),
				controlInstruction(instruction, OpCode.ADD, operandBase + 1, operandBase + 1, operandBase));
			const jump = prepareWindowCall(instructions, instruction, operandBase, call);
			if (operandBase !== 0) instructions.push(controlInstruction(instruction, OpCode.MOV, 0, -operandBase, ValueMoveKind.AddBase));
			softwareCalls.push({ origin: i, start, jump, end: instructions.length, baseDelta: operandBase,
				targets: call.targets, targetLive: call.targetLive, biosTarget: call.biosTarget });
			// The return values are still in their original slots. JMP
			// now takes its ordinary branch; firmware already closed the cells.
			const transfer = { ...instruction, a: instruction.op === OpCode.JMP ? 0 : instruction.a };
			if (transfer.op === OpCode.JMP) { instructions.push(transfer); branches.push(transfer); }
			else finish(transfer, body.instructions[i]);
			maxStack = Math.max(maxStack, callWindowEnd(operandBase, 0, call));
		} else if (entry !== undefined && tailTargetLoads?.has(i)) {
			// Define the outgoing lane without materializing the now-unused function address.
			instructions.push(controlInstruction(instruction, OpCode.KNIL, instruction.a + registerBias, 0));
		} else if (tailArgument !== undefined) {
			if (instruction.op === OpCode.MOV && instruction.b === tailArgument) continue;
			instructions.push(placeInstructionRegisters({ ...instruction, a: tailArgument }, slot => slot + registerBias));
		} else if (tail !== undefined) {
			// The argument expressions already ran in their original order. Move
			// their prepared slots down to the formals, without changing the link.
			if (!tail.directArguments) {
				const copied = Math.min(tail.parameters, decodeValueCount(instruction.b, 0));
				const source = instruction.a + registerBias + 1;
				for (let formal = 0; formal < copied; ++formal)
					instructions.push(controlInstruction(instruction, OpCode.MOV, registerBias + formal, source + formal));
				if (copied < tail.parameters)
					instructions.push(controlInstruction(instruction, OpCode.LOADNIL, registerBias + copied, tail.parameters - copied));
			}
		} else if (tailReturn !== undefined) {
			const jump = controlInstruction(instruction, OpCode.JMP, 0, 0);
			if (tailReturn.target === protoIndex) {
				jump.target = 0;
				branches.push(jump);
			} else jump.jumpProtoIndex = tailReturn.target;
			instructions.push(jump);
		} else if (entry !== undefined && entry.discardResults && instruction.op === CallOperation.Return) {
			// Keep every expression producer without overwriting the link.
			instructions.push(controlInstruction(instruction, OpCode.JREG, placement, 0, RegisterJumpMode.Jump));
		} else if (instruction.op === CallOperation.ReadCallable) {
			if (body.hardware) instructions.push(controlInstruction(instruction, OpCode.K0, instruction.a, 0),
				controlInstruction(instruction, OpCode.K0, instruction.a + 1, 0));
			else instructions.push(controlInstruction(instruction, OpCode.MOV, instruction.a, R.Callable),
				controlInstruction(instruction, OpCode.MOV, instruction.a + 1, R.CallableTag));
		} else if (instruction.op === CallOperation.ReadLink || entry === undefined && instruction.op === CallOperation.ArgumentCount) {
			const source = instruction.op === CallOperation.ArgumentCount ? R.Count : entry === undefined ? R.Link : placement;
			instructions.push(controlInstruction(instruction, OpCode.MOV, instruction.a + registerBias, source));
			if (activation?.frame.widths[body.instructions[i].a] === WordValueWidth.Pair)
				instructions.push(controlInstruction(instruction, OpCode.KSMI, instruction.a + 1, ValueTag.Integer));
		} else if (entry !== undefined && (instruction.op === CallOperation.ArgumentCount || instruction.op === CallOperation.Varargs)) {
			openEnd = lowerWindowVararg(instructions, instruction, entry, linkSlots);
		} else if (entry && activation && instruction.op === CallOperation.Return) {
			const open = instruction.b === 0;
			const count = open ? entry.max : decodeValueCount(instruction.b, 0), frame = activation.frame;
			// A declared word entry owns its fixed output count even when its
			// final language call returns an open, densely packed pair vector.
			const link = count ? Math.max(count, frame.wordCount, open ? instruction.a + 2 * count : 0) : 0;
			if (count) instructions.push(controlInstruction(instruction, OpCode.MOV, link, placement));
			if (open) emitWordPayloadTuple(instructions, instruction, windowArgumentLanes(frame, logical.a, count, logical.a), 0, 0, count);
			else emitWordPayloadTuple(instructions, instruction, frame, logical.a, 0, count);
			maxStack = Math.max(maxStack, link + 1);
			instructions.push(controlInstruction(instruction, OpCode.JREG, link, 0));
		} else if (entry !== undefined && instruction.op === CallOperation.Return) {
			const skip = returns!.suffixes.get(i);
			const suffix = skip === undefined ? undefined : windowVarargRange(entry.extras, skip);
			const producer = body.instructions[i - 1];
			const child = suffix !== undefined || instruction.b !== 0 ? undefined
				: producer.op === CallOperation.Varargs ? entry.extras : callees!.get(i - 1)!.callee;
			if (suffix !== undefined && suffix.min !== suffix.max) {
				lowerWindowVararg(instructions, instruction, entry, linkSlots, skip);
			} else if (child !== undefined && child.min !== child.max) {
				lowerOpenReturn(instructions, instruction, producer.a + entry.bias + child.max, entry, linkSlots, incomingEnd);
			} else {
				const count = suffix !== undefined ? suffix.max : child === undefined ? decodeValueCount(instruction.b, 0)
					: producer.a - instruction.a + child.max;
				const source = skip === undefined || count === 0 ? instruction.a + registerBias : entry.parameters + 1 + skip;
				const sourceEnd = source + count;
				const link = placement + fixedReturnLink(entry, sourceEnd - placement, count);
				if (link !== placement) {
					if (sourceEnd < link) instructions.push(controlInstruction(instruction, OpCode.LOADNIL, sourceEnd, link - sourceEnd));
					instructions.push(controlInstruction(instruction, OpCode.MOV, link, placement));
					linkSlots.push({ instruction: instructions.length, slot: link });
				}
				// Both ranges are contiguous and the destination is lower. A forward
				// register transfer keeps still-unread produced values intact.
				for (let result = 0; result < count; ++result)
					instructions.push(controlInstruction(instruction, OpCode.MOV, placement + result, source + result));
				const resultEnd = placement + count, maxEnd = placement + entry.max;
				const padEnd = link === placement ? maxEnd : Math.min(maxEnd, sourceEnd);
				if (entry.sealed && resultEnd < padEnd)
					instructions.push(controlInstruction(instruction, OpCode.LOADNIL, resultEnd, padEnd - resultEnd));
				if (entry.publishesCount) instructions.push(controlInstruction(instruction, OpCode.KSMI, entry.max, count));
				instructions.push(controlInstruction(instruction, OpCode.JREG, link, 0, RegisterJumpMode.Jump));
				if (link !== placement) linkSlots.push({ instruction: instructions.length, slot: placement });
			}
		} else {
			const call = callees?.get(i);
			if (call === undefined && instruction.op === CallOperation.Return) finish(instruction, body.instructions[i], incomingEnd);
			else if (call === undefined && instruction.op === CallOperation.Call) {
				const supplied = decodeValueCount(instruction.b, -1), wanted = decodeValueCount(instruction.c, -1);
				const destination = instruction.a + registerBias;
				const edge = edges?.get(i);
				const target = edge?.targets.length === 1 ? edge.targets[0].protoIndex : instruction.callProtoIndex;
				const formals = target == null ? undefined : directFrames.get(target);
				const next = body.instructions[i + 1];
				const callerFrame = directFrames.get(protoIndex);
				const scalar = callerFrame?.scalarResult;
				const forwards = next?.op === CallOperation.Return && next.c === ReturnSource.Registers
					&& (wanted === 0 || next.a === logical.a) && next.b === logical.c;
				const incoming = formals?.resultWire, outgoing = callerFrame?.resultWire;
				// A tail transfer leaves the target's words in place. Compare
				// physical offsets too: open and closed prefixes differ.
				const sameResultWire = outgoing || incoming
					? !!outgoing && !!incoming && wanted === outgoing.widths.length && wanted === incoming.widths.length
						&& outgoing.widths.every((width, i) => width === incoming.widths[i]
							&& (!width || outgoing.bases[i] === incoming.bases[i])
							&& (width !== WordValueWidth.Single || outgoing.homeTypes[i] === incoming.homeTypes[i]))
					: scalar === undefined && formals?.scalarResult === undefined
						? wanted < 0 || wanted === formals?.resultCount
						: wanted === 1 && scalar !== undefined && scalar === formals?.scalarResult;
				if (activation && !entry && !body.hardware && supplied >= 0 && target != null && !windows.has(target)
					&& forwards && !branchEntries.has(i + 1) && !(i && isSkipInstruction(body.instructions[i - 1]))
					&& !operands?.frontiers.has(i + 1) && activation.recordEnd === scratch.firstLocal
					&& sameResultWire) {
					const frame = activation.frame;
					emitWordValuePair(instructions, instruction, R.Callable, { slot: destination, width: frame.widths[logical.a] },
						frame.homeTypes[logical.a], R.Count);
					if (formals) emitDirectTuple(instructions, instruction, frame, logical.a + 1, formals, 0, supplied, formals.formalCount, R.Count);
					else emitWordTuple(instructions, instruction, frame, logical.a + 1, R.FirstLocal, supplied, R.Count);
					instructions.push(controlInstruction(instruction, OpCode.KSMI, R.Count, supplied),
						{ ...controlInstruction(instruction, OpCode.JMP, 0, 0), jumpProtoIndex: target });
					retiredReturn = i + 1;
					while (origins.length < instructions.length) origins.push(i);
					continue;
				}
				const base = activation === undefined ? destination : Math.max(activation.recordEnd, operandBase!,
					supplied < 0 ? activation.frame.bases[logical.a + 1] - R.FirstLocal : 0);
				let argumentEnd = incomingEnd;
				if (activation !== undefined && !activation.tupleLive?.[i]) {
					const frame = activation.frame, logical = body.instructions[i].a;
					if (supplied < 0) {
						new IndirectCallEmitter(instructions, instruction).placeOpenArguments(frame.bases[logical + 1],
							base + R.FirstLocal, incomingEnd!);
						argumentEnd = IndirectCallEmitter.openEnd;
					}
					const pack = (slot: number, lane: number) => emitWordValuePair(instructions, instruction, lane,
						{ slot: frame.bases[slot], width: frame.widths[slot] }, frame.homeTypes[slot], scratch.word);
					// The child can overlap the caller's dead locals, including
					// the callable itself. Preserve it while packing argument pairs.
					pack(logical, scratch.source);
					if (formals) emitDirectTuple(instructions, instruction, frame, logical + 1, formals, base, supplied, formals.formalCount, scratch.word);
					else if (supplied >= 0) emitWordTuple(instructions, instruction, frame, logical + 1, base + R.FirstLocal, supplied, scratch.word);
					instructions.push(controlInstruction(instruction, OpCode.MOV, base + R.Callable, scratch.source),
						controlInstruction(instruction, OpCode.MOV, base + R.CallableTag, scratch.source + 1));
				}
				openEnd = invoke(instruction, base, destination, supplied, wanted, body.instructions[i].a, i, argumentEnd);
			}
			else if (instruction.op === CallOperation.Varargs) {
				const requested = decodeValueCount(instruction.b, -1);
				const next = body.instructions[i + 1];
				if (requested < 0 && activation?.inlineExtras !== undefined && !body.hardware
					&& next?.op === CallOperation.Return && next.c === ReturnSource.Registers && next.b === 0
					&& next.a === body.instructions[i].a && !branchEntries.has(i + 1)
					&& !(i && isSkipInstruction(body.instructions[i - 1])) && !operands?.frontiers.has(i + 1)) {
					new IndirectCallEmitter(instructions, instruction).returnInlineExtras(body.proto.numParams, activation.inlineExtras);
					retiredReturn = i + 1;
				} else if (requested < 0 && borrowsOpenArgument(i)) {
					instructions.push(controlInstruction(instruction, OpCode.ADD, R.Limit, R.ExtraCount, R.ExtraCount),
						controlInstruction(instruction, OpCode.ADD, R.Limit, R.ExtraLane, R.Limit));
					openEnd = { register: R.Limit, suffix: { startRegister: R.ExtraLane, home: instruction.a } };
				} else {
					if (requested !== 0) new IndirectCallEmitter(instructions, instruction).arguments(instruction.a, requested, activation?.inlineExtras === undefined ? undefined : R.FirstLocal + 2 * body.proto.numParams, activation?.inlineExtras);
					if (requested < 0) openEnd = IndirectCallEmitter.openEnd;
				}
			}
			else if (activation !== undefined && instruction.op === OpCode.LOADNIL) {
				const frame = activation.frame, first = body.instructions[i].a;
				for (let slot = first; slot < first + instruction.b; ++slot)
					for (let word = 0; word < frame.widths[slot]; ++word)
						instructions.push(controlInstruction(instruction, OpCode.K0, frame.bases[slot] + word, 0));
			}
			else if (activation !== undefined && instruction.op === OpCode.MOV && instruction.c === ValueMoveKind.Copy) {
				const logical = body.instructions[i], frame = activation.frame;
				const width = frame.widths[logical.a], from = { slot: instruction.b, width: frame.widths[logical.b] };
				const type = activation.operandTypes[i];
				if (width === WordValueWidth.Pair) {
					if (writeTag) emitWordValuePair(instructions, instruction, instruction.a, from, type, scratch.word);
					else emitWordValuePayload(instructions, instruction, instruction.a, from, type);
				}
				else if (width === WordValueWidth.Single) {
					if (type === SsaValueType.Boolean && from.width === WordValueWidth.Pair)
						instructions.push(controlInstruction(instruction, OpCode.K1, scratch.word, 0),
							controlInstruction(instruction, OpCode.SUB, instruction.a, instruction.b + 1, scratch.word));
					else if (instruction.a !== instruction.b) instructions.push(instruction);
				}
			}
			else if (activation !== undefined && (instruction.op === OpCode.KNIL
				|| instruction.op === OpCode.KTRUE || instruction.op === OpCode.KFALSE)) {
				const width = activation.frame.widths[body.instructions[i].a];
				if (width === WordValueWidth.Pair) {
					const tag = instruction.op === OpCode.KNIL ? ValueTag.Nil : instruction.op === OpCode.KTRUE ? ValueTag.True : ValueTag.False;
					instructions.push(controlInstruction(instruction, OpCode.K0, instruction.a, 0));
					if (writeTag) instructions.push(controlInstruction(instruction, OpCode.KSMI, instruction.a + 1, tag));
				} else if (width === WordValueWidth.Single) instructions.push(
					controlInstruction(instruction, instruction.op === OpCode.KTRUE ? OpCode.K1 : OpCode.K0, instruction.a, 0));
			}
			else if (activation !== undefined && instruction.op === OpCode.MOV && instruction.c === ValueMoveKind.ReadBase) {
				instructions.push(instruction);
				if (activation.frame.widths[logical.a] === WordValueWidth.Pair && writeTag)
					instructions.push(controlInstruction(instruction, OpCode.KSMI, instruction.a + 1, ValueTag.Integer));
			}
			else if (instruction.op === ValueOperation.FromWords) {
				const { a, b, c } = instruction;
				const frame = activation!.frame, width = frame.widths[logical.a];
				if (width === WordValueWidth.Single) {
					// A proved Boolean occupies its truth word in a compact home;
					// the table representation has a zero payload and tag 1 or 2.
					if (frame.homeTypes[logical.a] === SsaValueType.Boolean)
						instructions.push(controlInstruction(instruction, OpCode.K1, scratch.word, 0),
							controlInstruction(instruction, OpCode.SUB, a, c, scratch.word));
					else if (a !== b) instructions.push(controlInstruction(instruction, OpCode.MOV, a, b));
				} else if (width === WordValueWidth.Pair) {
					// The destination can reuse either input home. Consume a tag
					// in the destination payload lane before overwriting that lane.
					if (a === c) instructions.push(controlInstruction(instruction, OpCode.MOV, a + 1, c));
					if (a !== b) instructions.push(controlInstruction(instruction, OpCode.MOV, a, b));
					if (a !== c && a + 1 !== c) instructions.push(controlInstruction(instruction, OpCode.MOV, a + 1, c));
				}
			}
			else if (instruction.op === ValueOperation.FromPayload) {
				if (instruction.a !== instruction.b) instructions.push(controlInstruction(instruction, OpCode.MOV, instruction.a, instruction.b));
				if (activation!.frame.widths[logical.a] === WordValueWidth.Pair && writeTag)
					emitWordValueTag(instructions, instruction, instruction.a + 1,
						{ slot: instruction.a, width: WordValueWidth.Single }, instruction.valueResultType ?? tagMask(instruction.c)!, scratch.word);
			}
			else if (entry && !activation && instruction.op === OpCode.MOV && (instruction.c === ValueMoveKind.Tag || instruction.c === ValueMoveKind.Payload)) {
				const type = borrowedTypes![i];
				const from = { slot: instruction.b + registerBias, width: WordValueWidth.Single };
				const target = instruction.a + registerBias;
				if (instruction.c === ValueMoveKind.Tag)
					emitWordValueTag(instructions, instruction, target, from, type, placement + entry.width - 1);
				else emitWordValuePayload(instructions, instruction, target, from, type);
			}
			else if (activation !== undefined && instruction.op === OpCode.MOV
				&& (instruction.c === ValueMoveKind.Tag || instruction.c === ValueMoveKind.Payload || instruction.c === ValueMoveKind.FloatFromBits)) {
				const logical = body.instructions[i].b;
				const from = { slot: instruction.b, width: activation.frame.widths[logical] };
				const type = activation.operandTypes[i];
				if (instruction.c === ValueMoveKind.Tag) emitWordValueTag(instructions, instruction, instruction.a, from, type, scratch.word);
				else emitWordValuePayload(instructions, instruction, instruction.a, from, type);
				if (activation.frame.widths[body.instructions[i].a] === WordValueWidth.Pair && writeTag)
					instructions.push(controlInstruction(instruction, OpCode.KSMI, instruction.a + 1,
						instruction.c === ValueMoveKind.FloatFromBits ? ValueTag.Float : ValueTag.Integer));
			}
			else if (activation !== undefined && instruction.op === OpCode.LOADK)
				emitConstant(instruction, activation.frame.widths[logical.a], writeTag);
			else if (activation !== undefined && (instruction.op === OpCode.SVC && instruction.b > 0
				|| instruction.op === OpCode.STORE_MEM_WORDS || instruction.op === OpCode.STORE_MEM_WORDS_D)) {
				// The hardware vector is contiguous even when the language homes aren't.
				const writeBack = instruction.op === OpCode.SVC;
				const frame = activation.frame, count = writeBack ? instruction.b : instruction.c;
				let contiguous = true;
				for (let n = 0; n < count; ++n)
					if (frame.bases[logical.a + n] !== instruction.a + n
						|| frame.widths[logical.a + n] === WordValueWidth.NoWord
						|| frame.homeTypes[logical.a + n] === SsaValueType.Boolean
						|| writeBack && frame.widths[logical.a + n] === WordValueWidth.Pair) {
						contiguous = false;
						break;
					}
				if (contiguous) instructions.push(instruction);
				else {
					const base = frame.wordCount;
					for (let n = 0; n < count; ++n) {
						const slot = logical.a + n;
						emitWordValuePayload(instructions, instruction, base + n, { slot: frame.bases[slot], width: frame.widths[slot] },
							frame.homeTypes[slot]);
					}
					instructions.push({ ...instruction, a: base });
					if (writeBack) for (let n = 0; n < count; ++n) {
						const slot = logical.a + n, lane = frame.bases[slot];
						if (frame.widths[slot] === WordValueWidth.NoWord) continue;
						instructions.push(controlInstruction(instruction, OpCode.MOV, lane, base + n));
						if (frame.widths[slot] === WordValueWidth.Pair)
							instructions.push(controlInstruction(instruction, OpCode.KSMI, lane + 1, ValueTag.Integer));
					}
					maxStack = Math.max(maxStack, base + count);
				}
			}
			else if (instruction.op === MemoryOperation.ReadPair) {
				instructions.push(controlInstruction(instruction, OpCode.LOAD_PAIR, instruction.a, instruction.b));
			}
			else if (call === undefined) {
				const lower = registerBias === 0 ? { ...instruction } : placeInstructionRegisters(instruction, slot => slot + registerBias);
				instructions.push(lower);
				// Remaining scalar producers write a raw word. Its representation
				// at definition does not depend on an SSA proof at a later use.
				if (activation && OPCODE_WRITES_REGISTER_A[lower.op] && lower.op !== OpCode.JAL
					&& lower.op !== OpCode.LOAD_PAIR && (lower.op !== OpCode.MOV || lower.c === ValueMoveKind.ReadIndexed)
					&& activation.frame.widths[logical.a] === WordValueWidth.Pair && writeTag)
					instructions.push(controlInstruction(instruction, OpCode.KSMI, lower.a + 1, ValueTag.Integer));
				if (isJump(lower) || (lower.op === OpCode.JREG && lower.branchTargets !== undefined)) branches.push(lower);
			} else {
				const { callee } = call;
				const destination = instruction.a + registerBias;
				const wanted = decodeValueCount(instruction.c, -1);
				// The callee owns its certified word ABI, including when named
				// directly by ordinary Lua instead of a compiler software intrinsic.
				const openWordResults = wanted < 0 && callee.min === callee.max;
				const fixedInputs = call.supplied.min === call.supplied.max;
				const wordCall = activation !== undefined && fixedInputs && (wanted >= 0 || openWordResults);
				const pairs = instruction.borrowedPairs ?? 0;
				const supplied = decodeValueCount(instruction.b, call.supplied.max);
				let vector = destination;
				if (wordCall && pairs === 0) vector = Math.max(activation.recordEnd, operandBase!);
				else if (wordCall) {
					const frame = activation.frame;
					// Preserve caller roots (including the borrowed pair homes below
					// destination). Pack raw inputs backwards and unpack results
					// forwards; neither transfer may overwrite an unread word.
					vector = Math.max(destination, activation.recordEnd, operandBase!);
					for (let n = 1; n <= supplied; ++n)
						vector = Math.max(vector, frame.bases[logical.a + n] - n - 2 * pairs);
					for (let n = 0; n < Math.min(wanted, callee.max); ++n) {
						const slot = logical.a + n;
						vector = Math.max(vector, frame.bases[slot] + frame.widths[slot] - 1 - n - 2 * pairs);
					}
				}
				const base = vector + 2 * pairs;
				if (wordCall) {
					// The last producer can return more pairs than have static
					// homes. Its first lane is allocated; its stride is the wire ABI.
					const suffix = instruction.b === 0 ? body.instructions[i - 1].a : logical.a + supplied + 1;
					const source = windowArgumentLanes(activation.frame, logical.a + 1, supplied, suffix);
					if (callee.values) emitDirectTuple(instructions, instruction, source, 0, callee.values.inputs,
						base, supplied, callee.parameters, scratch.word);
					else emitWordPayloadTuple(instructions, instruction, source, 0, base + 1, supplied);
				} else if (borrowed && !callee.values) {
					const source = borrowed.callInputs.get(i)!;
					emitWordPayloadTuple(instructions, instruction, source, 0, base + 1, supplied, registerBias);
				}
				if (pairs !== 0)
					emitWordTuple(instructions, instruction, activation!.frame, logical.a - pairs, vector, pairs, scratch.word);
				const jump = prepareWindowCall(instructions, instruction, base, call, incomingEnd);
				if (pairs && activation) {
					const roots = Array.from({ length: pairs }, (_, n) => (vector + 2 * n) | BLUA32_STACK_MAP_PAIR_BIT);
					(borrowedRoots ??= new Map()).set(jump + 1, roots);
				}
				const placement = callee.placement;
				if (wanted !== -1 && wanted > callee.max)
					instructions.push(controlInstruction(instruction, OpCode.LOADNIL, placement + callee.max, wanted - callee.max));
				const displacement = base - placement;
				if (displacement !== 0) instructions.push(controlInstruction(instruction, OpCode.MOV, 0, -displacement, ValueMoveKind.AddBase));
				if (pairs !== 0 && !wordCall && wanted !== 0) instructions.push(controlInstruction(instruction, OpCode.MOV, destination, base));
				if (wordCall) {
					const count = openWordResults ? callee.max : Math.min(wanted, callee.max), frame = activation.frame;
					if (openWordResults) maxStack = Math.max(maxStack, destination + 2 * count);
					const source = callee.values?.results ?? scalarWindowLanes(new Uint16Array(count)
						.fill(instruction.softwareResultTag === undefined ? SsaValueType.Integer : tagMask(instruction.softwareResultTag)!));
					if (openWordResults) emitWordTuple(instructions, instruction, source, 0, destination, count, scratch.word, base);
					else emitDirectTuple(instructions, instruction, source, 0, frame, 0, count, count, scratch.word, base, logical.a);
					for (let n = callee.max; n < wanted; ++n) {
						const slot = logical.a + n;
						for (let w = 0; w < activation.frame.widths[slot]; ++w)
							instructions.push(controlInstruction(instruction, OpCode.K0, activation.frame.bases[slot] + w, 0));
					}
				}
				if (wordCall && openWordResults) openEnd = { constant: destination + 2 * callee.max };
				else if (wanted === -1 && callee.publishesCount) {
					// The callee published its result count; turn it into the open end in place.
					const countSlot = displacement + callee.max;
					if (displacement !== 0) {
						instructions.push(controlInstruction(instruction, OpCode.KSMI, countSlot + 1, displacement),
							controlInstruction(instruction, OpCode.ADD, countSlot, countSlot, countSlot + 1));
						maxStack = Math.max(maxStack, countSlot + 2);
					}
					openEnd = { register: countSlot };
				} else if (wanted === -1) openEnd = { constant: displacement + placement + callee.max };
				softwareCalls.push({ origin: i, start: starts[i], jump, end: instructions.length,
					baseDelta: displacement, targets: call.targets, targetLive: call.targetLive, biosTarget: call.biosTarget });
				if (entry === undefined || activation) maxStack = Math.max(maxStack, callWindowEnd(base, wanted, call));
			}
		}
		// A transfer whose operands are already in place emits no instruction.
		if (guard) guard.end = instructions.length;
		const first = instructions[starts[i]];
		if (first !== undefined) {
			first.statementRange = instruction.statementRange;
			first.resumeRange = instruction.resumeRange;
			first.resumeId = instruction.resumeId;
		}
		for (let written = starts[i]; written < instructions.length; ++written) origins.push(i);
	}
	starts[body.instructions.length] = instructions.length;
	for (const instruction of branches) rewriteBranchTargets(instruction, index => starts[index]);
	let stackMapContinuations: StackMapContinuation[] | undefined;
	if (activation || entry) {
		const lent = new Map(softwareCalls.map(call => [call.jump + 1, call.baseDelta]));
		for (const continuation of dynamicCloses) lent.set(continuation, BLUA32_STACK_MAP_SAVED_BASIS);
		const points: number[] = [], continuations: number[] = [];
		for (let pc = 0; pc < instructions.length; ++pc) {
			const row = instructions[pc];
			if (!(row.op === OpCode.JAL || row.op === OpCode.JREG && row.c === RegisterJumpMode.Link
				|| row.op === OpCode.SVC)) continue;
			const origin = origins[pc];
			if (activation && !activation.reachable[origin]) continue;
			if (points[points.length - 1] !== origin) points.push(origin);
			continuations.push(pc + 1);
		}
		const roots = activation?.rootMaps ?? borrowed?.roots;
		if (activation && observe) {
			const actualRoots = new Map<number, CallRootMap>();
			for (const point of points) actualRoots.set(point, activation.rootMaps.get(point)!);
			observe.roots(actualRoots);
		}
		let move = 0, linkLane = placement;
		stackMapContinuations = continuations.map(instruction => {
			while (move < linkSlots.length && linkSlots[move].instruction < instruction) linkLane = linkSlots[move++].slot;
			let map = roots?.get(origins[instruction - 1]) ?? { roots: [] };
			if (borrowed) map = { roots: map.roots.map(root => root + registerBias) };
			const unwind = { terminal: body.hardware || undefined, linkLane: entry ? linkLane : undefined, lentDelta: lent.get(instruction) };
			const heldRoots = borrowedRoots?.get(instruction);
			return heldRoots ? { instruction, ...map, ...unwind, roots: [...map.roots, ...heldRoots] } : { instruction, ...map, ...unwind };
		});
	}
	return simplifyPhysicalControlFlow({ instructions, origins, starts, maxStack, extraLaneInstruction, reserveWindowInstruction: preflight, stackMapContinuations,
		registerBias: registerBias + generalBias, softwareEntry: entry !== undefined, softwareCalls, linkSlots }, skipGuards);
}

/**
 * A software-only entry has one physical body. An address escape or one
 * unmatched calling convention keeps the whole symbol in the language ABI.
 */
export function lowerWindowCalls(bodies: readonly Body[], staticProtos: ReadonlySet<number>, escaped: ReadonlySet<number>,
	allocateWordActivation: (proto: number, direct: boolean, closed: boolean, boundedExtras: number | undefined, wordEntry?: boolean) => WordActivation, resolveSymbol: (target: ProgramCodeFunctionTarget) => number | undefined, resolveClosure: ClosureUpvalueResolver,
	functionAddressConstant: (proto: number) => number, externalResults: ReadonlyMap<number, number>,
	biosImports: ReadonlyMap<number, ProgramFunctionSymbol>,
	closeTarget?: ProgramCodeFunctionTarget, indirectTarget?: ProgramCodeFunctionTarget, captureReadTarget?: ProgramCodeFunctionTarget, captureWriteTarget?: ProgramCodeFunctionTarget, observe?: SsaValueTypeObserver): WindowCallLowering {
	const signatures = new Map<number, BodyReturns>();
	for (const proto of staticProtos) {
		if (escaped.has(proto)) continue;
		const returns = boundedBodyReturns(bodies[proto]);
		if (returns !== undefined) signatures.set(proto, returns);
	}
	for (const proto of externalResults.keys()) {
		if (!signatures.has(proto)) throw new Error(`Software entry ${proto} has ${escaped.has(proto) ? 'an escaped function address' : 'no bounded callable body'}.`);
	}
	const sites = new Map<number, CallSite[]>(), allSites: CallSite[] = [];
	const importedSites = new Map<number, Map<number, WindowCallSite>>();
	const captureIssuers = new Set<number>();
	const exclusive = new Set(staticProtos);
	const directUses = new Map<number, { caller: number; pc: number }[]>();
	for (let caller = 0; caller < bodies.length; ++caller) {
		const { proto, instructions } = bodies[caller];
		let entries: Set<number> | undefined;
		let proof: ReturnType<typeof createCallTargetProof> | undefined;
		let found: Set<number> | undefined;
		const captured = capturedCallHomes(instructions, proto.maxStack, resolveClosure);
		const opensCaptures = captured !== undefined;
		if (closeTarget !== undefined && captured?.includes(1))
			captureIssuers.add(caller);
		for (let i = 0; i < instructions.length; ++i) {
			const required = instructions[i].softwareCall;
			const target = required ?? instructions[i].symbolicReloc;
			if (target === undefined) continue;
			const callee = resolveSymbol(target);
			const imported = target.kind === 'bios_function' ? biosImports.get(target.importIndex) : undefined;
			if (imported === undefined && (callee === undefined || !staticProtos.has(callee) || escaped.has(callee))) continue;
			if (entries === undefined) {
				entries = new Set();
				for (const instruction of instructions) visitBranchTargets(instruction, entry => entries!.add(entry));
			}
			proof ??= createCallTargetProof(instructions, proto.maxStack, entries, resolveClosure, captured);
			let call = required !== undefined ? i : proof.direct(i);
			if (imported !== undefined) {
				if (call < 0 || instructions[call].b === 0 || instructions[call].c === 0)
					throw new Error(`Software import '${imported.path}:${imported.exportPathKey}' requires a fixed direct call.`);
				let byPc = importedSites.get(caller);
				if (byPc === undefined) importedSites.set(caller, byPc = new Map());
				const external = importedSoftwareCall(target, imported, decodeValueCount(instructions[call].b, 0));
				if (!windowFitsAt(instructions[call].a, decodeValueCount(instructions[call].c, -1), external))
					throw new Error(`Software import '${imported.path}:${imported.exportPathKey}' has no encodable call window.`);
				byPc.set(call, external);
				continue;
			}
			// Knowing where the call goes does not require knowing its
			// return count or certifying a frameless firmware body.
			if (call < 0) exclusive.delete(callee!);
			else {
				const uses = directUses.get(callee!);
				const site = { caller, pc: call };
				if (uses) uses.push(site); else directUses.set(callee!, [site]);
				instructions[call].callProtoIndex = callee;
			}
			// A borrowed firmware window does not own this caller's open
			// cells. Keep the language activation, but retain a proved direct
			// target when its callable home itself cannot escape.
			if (opensCaptures && required === undefined && !externalResults.has(callee!)) signatures.delete(callee!);
			if (!signatures.has(callee!)) continue;
			const direct = call !== -1;
			let targets: readonly number[] = [callee!];
			let targetLive: readonly number[] = [];
			if (call === -1 && !opensCaptures) {
				const choice = proof.joined(i);
				if (choice !== undefined) {
					const symbols = choice.loads.map(load => resolveSymbol(instructions[load].symbolicReloc!));
					if (symbols.every(symbol => symbol !== undefined)) {
						call = choice.instruction;
						targets = [...new Set(symbols)];
						if (targets.length > 1) targetLive = choice.live;
					}
				}
			}
			if (call < 0) {
				signatures.delete(callee!);
				continue;
			}
			if (found?.has(call)) continue;
			(found ??= new Set()).add(call);
			const instruction = instructions[call];
			const ret = instructions[call + 1];
			const returns = signatures.get(caller);
			const tailDefinition = required === undefined && direct && instruction.b !== 0 && returns !== undefined
				&& !returns.variadic && !returns.readsArgumentCount && returns.suffixes.size === 0
				&& ret?.op === CallOperation.Return && ret.c === ReturnSource.Registers && ret.a === instruction.a
				&& ret.b === instruction.c && !entries.has(call + 1) ? i : -1;
			let producer = -1;
			if (instruction.b === 0) {
				const previous = instructions[call - 1];
				// The direct proof excludes other incoming edges; a finite choice
				// may join at the call, so an open source must be exclusive too.
				if (previous === undefined || previous.a <= instruction.a || entries.has(call)
					|| !((previous.op === CallOperation.Call && previous.c === 0) || (previous.op === CallOperation.Varargs && previous.b === 0))) {
					for (const target of targets) signatures.delete(target);
					continue;
				}
				producer = call - 1;
			}
			const site = { caller, instruction: call, producer, targets, targetLive, tailDefinition };
			allSites.push(site);
			for (const target of targets) {
				const uses = sites.get(target);
				if (uses === undefined) sites.set(target, [site]);
				else uses.push(site);
			}
		}
	}
	const wordEntries = new Set<number>();
	const projections = new Map<number, Uint16Array>();
	const borrowedValues = new Map<number, BorrowedValues>();
	const candidates = new Map<number, WindowCandidate>();
	const edges = new Map<number, Map<number, CallEdge>>();
	for (const [protoIndex, returns] of signatures) {
		if (!sites.has(protoIndex)) {
			if (!externalResults.has(protoIndex)) continue;
			sites.set(protoIndex, []);
		}
		const rows = bodies[protoIndex].instructions;
		let types: ReturnType<typeof inferSsaValueTypes> | undefined;
		if (!externalResults.has(protoIndex)) {
			types = bodies[protoIndex].borrowedTypes();
			const values = proveBorrowedValues(bodies[protoIndex], types, resolveClosure);
			if (values === undefined) continue;
			borrowedValues.set(protoIndex, values);
		}
		// Captures and borrowed tuples transport language values, not raw
		// words. Their source lanes belong to a word activation.
		if (rows.some(row => row.borrowedPairs || row.op === CallOperation.ReadCapture || row.op === CallOperation.WriteCapture)) {
			if (!externalResults.has(protoIndex)) continue;
			wordEntries.add(protoIndex);
		}
		if (rows.some(row => row.op === OpCode.MOV && (row.c === ValueMoveKind.Tag || row.c === ValueMoveKind.Payload))) {
			types ??= bodies[protoIndex].borrowedTypes();
			const operands = new Uint16Array(rows.length);
			let pairs = false;
			for (let pc = 0; pc < rows.length; ++pc) {
				const row = rows[pc];
				if (row.op !== OpCode.MOV || (row.c !== ValueMoveKind.Tag && row.c !== ValueMoveKind.Payload)) continue;
				const type = types.operand(pc, 'b');
				operands[pc] = type;
				pairs ||= wordValueWidth(type) === WordValueWidth.Pair;
			}
			if (pairs) {
				if (!externalResults.has(protoIndex)) continue;
				wordEntries.add(protoIndex);
			}
			projections.set(protoIndex, operands);
		}
		const candidate: WindowCandidate = { protoIndex, returns, dependencies: [], complete: true,
			index: -1, lowlink: 0, component: -1, active: false };
		candidates.set(protoIndex, candidate);
	}
	for (const site of allSites) {
		const targets = site.targets.map(target => candidates.get(target));
		if (!targets.every(target => target !== undefined)) {
			for (const target of targets) if (target !== undefined) target.complete = false;
			continue;
		}
		let byPc = edges.get(site.caller);
		if (byPc === undefined) edges.set(site.caller, byPc = new Map());
		byPc.set(site.instruction, { targets, site });
	}
	for (const candidate of candidates.values()) {
		const { protoIndex, dependencies } = candidate;
		const instructions = bodies[protoIndex].instructions;
		const callees = edges.get(protoIndex);
		for (let i = 0; i < instructions.length; ++i) {
			if (instructions[i].op !== CallOperation.Call) continue;
			const edge = callees?.get(i);
			if (edge === undefined) {
				// A fixed tuple can use the managed call convention inside a
				// fixed-result firmware entry; it does not change that entry ABI.
				if (!externalResults.has(protoIndex) || instructions[i].b === 0 || instructions[i].c === 0)
					candidate.complete = false;
			} else dependencies.push(...edge.targets);
		}
	}
	const components = stronglyConnectedComponents(candidates.values());
	tailComponents: for (const component of components) {
		const group = component[0].component;
		if (component.length === 1 && !component[0].dependencies.includes(component[0])) continue;
		const transfers: Map<number, TailTransfer>[] = [];
		for (const member of component) {
			if (!member.complete) continue tailComponents;
			const internal = new Map<number, TailTransfer>();
			for (const [pc, { targets, site }] of edges.get(member.protoIndex)!) {
				if (!targets.some(target => target.component === group)) continue;
				if (targets.length !== 1 || site.tailDefinition < 0 || bodies[member.protoIndex].instructions[pc].c !== 0)
					continue tailComponents;
				const target = targets[0].protoIndex;
				const parameters = bodies[target].proto.numParams;
				if (parameters + 1 > MAX_EXT_REGISTER_A) continue tailComponents;
				internal.set(pc, { definition: site.tailDefinition, target, parameters });
			}
			transfers.push(internal);
		}
		if (!component.some((member, index) => member.returns.max !== -1
			|| member.returns.forwarded.some(pc => !transfers[index].has(pc - 1)))) continue;
		if (!component.some(member => sites.get(member.protoIndex)!.some(site => candidates.get(site.caller)?.component !== group))) continue;
		for (let i = 0; i < component.length; ++i) component[i].tailTransfers = transfers[i];
	}

	// Joined calls and tail-transfer components share one result ABI. Only
	// real calls observe a result; a tail transfer retains the original link.
	const isTailSite = (site: CallSite) => candidates.get(site.caller)?.tailTransfers?.has(site.instruction) === true;
	const observedResults = new Set(externalResults.keys());
	for (const proto of externalResults.keys()) {
		if (!candidates.has(proto)) throw new Error(`Software entry ${bodies[proto].id} has an unsupported use as a Function value.`);
	}
	for (const site of allSites) {
		if (!isTailSite(site) && bodies[site.caller].instructions[site.instruction].c !== 1)
			for (const target of site.targets) observedResults.add(target);
	}
	for (const target of observedResults) {
		for (const site of sites.get(target)!)
			for (const other of site.targets) observedResults.add(other);
		const candidate = candidates.get(target);
		if (candidate?.tailTransfers !== undefined)
			for (const peer of components[candidate.component]) observedResults.add(peer.protoIndex);
	}

	// Operand counts do not depend on the transitive window extent. For
	// example B(A()) can borrow both A and B even if the body of A calls B.
	// Only a real cycle in the count provenance prevents a finite proof.
	const argumentBounds = new Map<CallSite, ResultRange>();
	const inputBounds = new Map<number, ResultRange | null>();
	const resultBounds = new Map<number, ResultRange | null>();
	const extraBounds = (input: ResultRange, parameters: number): ResultRange =>
		({ min: Math.max(0, input.min - parameters), max: Math.max(0, input.max - parameters) });
	function boundCall(site: CallSite): ResultRange | null {
		const prior = argumentBounds.get(site);
		if (prior !== undefined) return prior;
		const instructions = bodies[site.caller].instructions;
		const call = instructions[site.instruction];
		let bounds: ResultRange;
		if (site.producer === -1) {
			const count = decodeValueCount(call.b, 0);
			bounds = { min: count, max: count };
		} else {
			const producer = instructions[site.producer];
			let results: ResultRange | null;
			if (producer.op === CallOperation.Varargs) {
				if (!candidates.has(site.caller)) return null;
				const input = boundInputs(site.caller);
				results = input === null ? null : extraBounds(input, bodies[site.caller].proto.numParams);
			} else {
				const edge = edges.get(site.caller)?.get(site.producer);
				results = edge === undefined ? null : edgeResultBounds(edge);
			}
			if (results === null) return null;
			const prefix = producer.a - call.a - 1;
			bounds = { min: prefix + results.min, max: prefix + results.max };
		}
		argumentBounds.set(site, bounds);
		return bounds;
	}
	function boundInputs(protoIndex: number): ResultRange | null {
		const prior = inputBounds.get(protoIndex);
		if (prior !== undefined) return prior;
		inputBounds.set(protoIndex, null);
		let min = Infinity, max = -1;
		if (externalResults.has(protoIndex)) min = max = bodies[protoIndex].proto.numParams;
		for (const site of sites.get(protoIndex)!) {
			const bounds = boundCall(site);
			if (bounds === null) return null;
			min = Math.min(min, bounds.min);
			max = Math.max(max, bounds.max);
		}
		const bounds = { min, max };
		inputBounds.set(protoIndex, bounds);
		return bounds;
	}
	function boundResults(candidate: WindowCandidate): ResultRange | null {
		const { protoIndex, tailTransfers } = candidate;
		if (!observedResults.has(protoIndex)) return { min: 0, max: 0 };
		const prior = resultBounds.get(protoIndex);
		if (prior !== undefined) return prior;
		const members = components[candidate.component];
		if (members.length !== 1 && tailTransfers === undefined) return null;
		for (const member of members) resultBounds.set(member.protoIndex, null);
		let min = Infinity, max = -1;
		for (const member of members) {
			const { protoIndex, returns, tailTransfers } = member;
			const { proto, instructions } = bodies[protoIndex];
			min = Math.min(min, returns.min);
			max = Math.max(max, returns.max);
			let extras: ResultRange | undefined;
			if (returns.suffixes.size !== 0 || returns.forwarded.some(pc => instructions[pc - 1].op === CallOperation.Varargs)) {
				const inputs = boundInputs(protoIndex);
				if (inputs === null) return null;
				extras = extraBounds(inputs, proto.numParams);
			}
			for (const pc of returns.forwarded) {
				if (tailTransfers?.has(pc - 1)) continue;
				const previous = instructions[pc - 1];
				const edge = edges.get(protoIndex)?.get(pc - 1);
				const results = previous.op === CallOperation.Varargs ? extras! : edge === undefined ? null : edgeResultBounds(edge);
				if (results === null) return null;
				const prefix = previous.a - instructions[pc].a;
				min = Math.min(min, prefix + results.min);
				max = Math.max(max, prefix + results.max);
			}
			for (const skip of returns.suffixes.values()) {
				const suffix = windowVarargRange(extras!, skip);
				min = Math.min(min, suffix.min);
				max = Math.max(max, suffix.max);
			}
		}
		const bounds = { min, max };
		for (const member of members) resultBounds.set(member.protoIndex, bounds);
		return bounds;
	}
	function edgeResultBounds(edge: CallEdge): ResultRange | null {
		const bounds = boundResults(edge.targets[0]);
		if (bounds === null) return null;
		for (let index = 1; index < edge.targets.length; ++index) {
			const other = boundResults(edge.targets[index]);
			if (other === null || bounds.min !== other.min || bounds.max !== other.max) return null;
		}
		return bounds;
	}

	// Certify the acyclic call graph bottom-up, but size each physical view
	// from its own instructions and outgoing transfer registers only.
	const windows = new Map<number, WindowLayout>();
	// A declared fixed firmware signature is an ABI, not a candidate for
	// the borrowed-window optimization. Its internal calls need not use it.
	for (const [proto, count] of externalResults) {
		const signature = signatures.get(proto)!;
		if (signature.variadic || signature.readsArgumentCount || signature.suffixes.size) continue;
		const parameters = bodies[proto].proto.numParams;
		wordEntries.add(proto);
		windows.set(proto, { min: count, max: count, parameters, extras: { min: 0, max: 0 }, bias: 1, placement: 0,
			width: Math.max(count, parameters + 1), scratch: 0, sealed: false, argumentCountSlot: 0,
			argumentCount: parameters, discardResults: !count, publishesCount: false });
	}
	function sharedWindow(edge: CallEdge): WindowLayout | undefined {
		const first = windows.get(edge.targets[0].protoIndex);
		if (first === undefined) return;
		let width = first.width;
		for (let index = 1; index < edge.targets.length; ++index) {
			const other = windows.get(edge.targets[index].protoIndex);
			if (other === undefined || other.min !== first.min || other.max !== first.max || other.bias !== first.bias
				|| other.parameters !== first.parameters || other.argumentCountSlot !== first.argumentCountSlot
				|| !sameWindowResults(first, other)
				|| first.values && (!other.values || !sameLaneTypes(first.values.inputs, other.values.inputs))) return;
			width = Math.max(width, other.width);
		}
		return width === first.width ? first : { ...first, width };
	}
	function sizeWindow({ protoIndex, returns, tailTransfers }: WindowCandidate, { min, max }: ResultRange,
		publishesCount: boolean, sealed: boolean): WindowLayout | undefined {
		const { proto, instructions } = bodies[protoIndex];
		const inputs = boundInputs(protoIndex);
		if (inputs === null) return;
		const parameters = proto.numParams;
		const extras = extraBounds(inputs, parameters);
		const discardResults = !observedResults.has(protoIndex);
		const returnsSuffix = !discardResults && returns.suffixes.size !== 0;
		let dynamicSuffix = false;
		if (returnsSuffix && extras.min !== extras.max) {
			for (const skip of returns.suffixes.values()) {
				if (skip < extras.max) { dynamicSuffix = true; break; }
			}
		}
		const dynamicVararg = extras.min !== extras.max && returns.hasOpenVararg;
		const dynamicCount = inputs.min !== inputs.max && (returns.readsArgumentCount || dynamicSuffix || dynamicVararg);
		const tupleEnd = returns.variadic || returnsSuffix || dynamicCount ? Math.max(parameters, inputs.max) + 1 : 1;
		const argumentCountSlot = dynamicCount ? tupleEnd : 0;
		const inputPrefix = tupleEnd + +dynamicCount;
		const needsVarargScratch = dynamicSuffix || dynamicVararg;
		const scratch = needsVarargScratch ? Math.max(inputPrefix, dynamicSuffix ? max + +publishesCount : 0) : 0;
		const bias = needsVarargScratch ? scratch + WINDOW_VARARG_SCRATCH_WORDS + +dynamicSuffix : inputPrefix;
		if ((needsVarargScratch && bias - 1 > MAX_ABX_REGISTER_A)
			|| instructions.some(instruction => (instruction.format !== 'ABC' || (instruction.op === CallOperation.ArgumentCount && !dynamicCount))
				&& instruction.a + bias > MAX_ABX_REGISTER_A)) return;
		let width = Math.max(proto.maxStack, parameters) + bias;
		for (const instruction of instructions) {
			if (instruction.op === CallOperation.Varargs && instruction.b === 0) {
				const end = instruction.a + bias + extras.max;
				if (extras.min === extras.max && end > MAX_EXT_REGISTER_A) return;
				width = Math.max(width, end);
			}
		}
		let forwardEnd = -1;
		const callees = edges.get(protoIndex);
		if (callees !== undefined) {
			for (const [pc, edge] of callees) {
				if (tailTransfers?.has(pc)) continue;
				const { a, c, borrowedPairs } = instructions[pc], base = a + bias + 2 * (borrowedPairs ?? 0), wanted = decodeValueCount(c, -1);
				const callee = sharedWindow(edge), supplied = boundCall(edge.site);
				if (callee === undefined || supplied === null) return;
				const call = { callee, supplied };
				if (!windowFitsAt(base, wanted, call)) return;
				width = Math.max(width, callWindowEnd(base, wanted, call));
			}
		}
		if (!discardResults) {
			for (const pc of returns.forwarded) {
				if (tailTransfers?.has(pc - 1)) continue;
				const producer = instructions[pc - 1];
				const child = producer.op === CallOperation.Varargs ? extras : sharedWindow(callees!.get(pc - 1)!)!;
				if (child.min !== child.max) forwardEnd = Math.max(forwardEnd, producer.a + bias + child.max);
			}
		}
		if (forwardEnd !== -1) {
			const end = Math.max(forwardEnd, max) + FORWARD_CONTROL_WORDS;
			if (end - 1 > MAX_ABX_REGISTER_A) return;
			width = Math.max(width, end);
		}
		const window = { min, max, width, sealed, bias, parameters, extras, scratch, argumentCountSlot, argumentCount: inputs.min,
			discardResults, publishesCount, placement: 0, values: borrowedValues.get(protoIndex) };
		if (max !== 0) {
			for (let pc = 0; pc < instructions.length; ++pc) {
				const instruction = instructions[pc];
				if (instruction.op !== CallOperation.Return || tailTransfers?.has(pc - 1)) continue;
				const skip = returns.suffixes.get(pc);
				const suffix = skip === undefined ? undefined : windowVarargRange(extras, skip);
				if (suffix !== undefined && suffix.min !== suffix.max) continue;
				const producer = instructions[pc - 1];
				const child = suffix !== undefined || instruction.b !== 0 ? undefined
					: producer.op === CallOperation.Varargs ? extras : sharedWindow(callees!.get(pc - 1)!);
				if (child !== undefined && child.min !== child.max) continue;
				const count = suffix !== undefined ? suffix.max : child === undefined ? decodeValueCount(instruction.b, 0)
					: producer.a - instruction.a + child.max;
				const source = skip === undefined || count === 0 ? instruction.a + bias : parameters + 1 + skip;
				width = Math.max(width, fixedReturnLink(window, source + count, count) + 1);
			}
		}
		if (instructions.some(instruction => instruction.op === MemoryOperation.CopyPair)) width += 2;
		if (projections.has(protoIndex)) ++width;
		if (width > MAX_EXT_REGISTER_A + 1) return;
		window.width = width;
		return window;
	}
	certify: for (const component of components) {
		const candidate = component[0];
		if (windows.has(candidate.protoIndex)) continue;
		if (!candidate.complete || (candidate.tailTransfers === undefined
			&& (component.length !== 1 || candidate.dependencies.includes(candidate)))) continue;
		const results = boundResults(candidate);
		if (results === null) continue;
		const { min, max } = results;
		if (component.some(member => {
			const fixedResults = externalResults.get(member.protoIndex);
			return fixedResults !== undefined && (min !== fixedResults || max !== fixedResults);
		})) continue;
		let publishesCount = false, sealed = false;
		if (min !== max) {
			for (const member of component) for (const site of sites.get(member.protoIndex)!) {
				if (isTailSite(site)) continue;
				const c = bodies[site.caller].instructions[site.instruction].c;
				publishesCount ||= c === 0;
				sealed ||= decodeValueCount(c, -1) > min;
			}
			sealed ||= publishesCount;
			if (publishesCount && max > MAX_ABX_REGISTER_A) continue;
		}
		const layouts: WindowLayout[] = [];
		let width = 0;
		for (const member of component) {
			const window = sizeWindow(member, results, publishesCount, sealed);
			if (window === undefined) continue certify;
			if (layouts.length !== 0 && !sameWindowResults(layouts[0], window)) continue certify;
			layouts.push(window);
			width = Math.max(width, window.width);
		}
		// The original caller backs the maximum extent of every possible
		// tail peer. Publish the component together only after all uses fit.
		for (let i = 0; i < component.length; ++i) {
			const window = layouts[i];
			window.width = width;
			for (const site of sites.get(component[i].protoIndex)!) {
				if (isTailSite(site)) continue;
				const { a, c } = bodies[site.caller].instructions[site.instruction], wanted = decodeValueCount(c, -1);
				if (!windowFitsAt(a, wanted, { callee: window, supplied: argumentBounds.get(site)! })) continue certify;
			}
		}
		for (let i = 0; i < component.length; ++i) windows.set(component[i].protoIndex, layouts[i]);
	}
	// A joined site either has one physical ABI for the complete target
	// set, or every arm keeps its ordinary tagged CodeFunction relocation.
	for (const site of allSites) {
		if (site.targets.length === 1) continue;
		const edge = edges.get(site.caller)?.get(site.instruction);
		if (edge !== undefined && sharedWindow(edge) === undefined)
			for (const target of site.targets) windows.delete(target);
	}
	// A producer can have a finite result shape but still fail to acquire a
	// raw body (e.g. outgoing controls do not encode). Open input needs its physical
	// initialized suffix; drop that consumer and every dependent raw body.
	const dependents = new Map<number, number[]>(), unavailable: number[] = [];
	function requireWindow(owner: number, target: number): void {
		const list = dependents.get(target);
		if (list === undefined) dependents.set(target, [owner]);
		else list.push(owner);
	}
	for (const { protoIndex } of candidates.values()) {
		if (wordEntries.has(protoIndex) && windows.has(protoIndex)) continue;
		if (!windows.has(protoIndex)) {
			unavailable.push(protoIndex);
			continue;
		}
		for (const [pc, edge] of edges.get(protoIndex) ?? []) {
			const call = bodies[protoIndex].instructions[pc];
			// A fixed firmware entry owns its external word signature. It can
			// call a pair entry without imposing that word signature on it.
			if (externalResults.has(protoIndex) && !call.softwareCall && call.b !== 0 && call.c !== 0) continue;
			for (const target of edge.targets) requireWindow(protoIndex, target.protoIndex);
		}
		for (const site of sites.get(protoIndex)!) {
			for (const target of site.targets) if (target !== protoIndex) requireWindow(protoIndex, target);
			if (site.producer === -1) continue;
			const producer = bodies[site.caller].instructions[site.producer];
			if (producer.op === CallOperation.Varargs) requireWindow(protoIndex, site.caller);
			else for (const target of edges.get(site.caller)!.get(site.producer)!.targets)
				requireWindow(protoIndex, target.protoIndex);
		}
	}
	for (const [target, window] of windows) {
		for (const site of sites.get(target)!) {
			const caller = bodies[site.caller];
			const wanted = decodeValueCount(caller.instructions[site.instruction].c, -1);
			const supplied = boundCall(site);
			// A certified scalar wire can be packed from language homes. An
			// unbounded tuple still requires its ordinary activation contract.
			if (window.values && supplied !== null && supplied.min === supplied.max
				&& (wanted >= 0 || window.min === window.max)) continue;
			if (externalResults.has(target)) {
				if (window.min === window.max || wanted >= 0 && wanted <= window.min) continue;
			}
			requireWindow(target, site.caller);
			if (!windows.has(site.caller) && windows.delete(target)) unavailable.push(target);
		}
	}
	for (let i = 0; i < unavailable.length; ++i) {
		const applications = dependents.get(unavailable[i]);
		if (applications === undefined) continue;
		for (const owner of applications) if (windows.delete(owner)) unavailable.push(owner);
	}

	// When every direct caller already supplies the same slots, a leaf can
	// name them directly. No register shuffling, window switch or code clone.
	for (const [index, window] of windows) {
		if (externalResults.has(index) || bodies[index].instructions.some(row => row.op === OpCode.MOV && row.c === ValueMoveKind.ReadBase)) continue; // external callers use R0, not the local call sites' placement
		const candidate = candidates.get(index)!;
		const { returns, dependencies, tailTransfers } = candidate;
		if (window.bias !== 1 || window.min !== window.max || dependencies.some(dependency => dependency !== candidate)
			|| returns.readsArgumentCount || returns.variadic || (!window.discardResults && returns.suffixes.size !== 0)) continue;
		const sitesAtEntry = sites.get(index)!;
		const uses = tailTransfers === undefined ? sitesAtEntry : sitesAtEntry.filter(site => !isTailSite(site));
		const { caller, instruction } = uses[0];
		if (uses.some(site => !windows.has(site.caller))) continue;
		const placement = bodies[caller].instructions[instruction].a + windows.get(caller)!.bias;
		if (placement === 0 || placement > MAX_ABX_REGISTER_A || placement + window.width > MAX_EXT_REGISTER_A + 1) continue;
		if (tailTransfers !== undefined && placement + window.bias + window.parameters > MAX_EXT_REGISTER_A) continue;
		if (uses.some(site => site.targets.length !== 1
			|| bodies[site.caller].instructions[site.instruction].a + (windows.get(site.caller)?.bias ?? 0) !== placement)) continue;
		if (bodies[index].instructions.some(row => row.format !== 'ABC' && row.a + window.bias + placement > MAX_ABX_REGISTER_A)) continue;
		window.placement = placement;
	}

	function firmwareWindow(symbol: ProgramCodeFunctionTarget | undefined, parameters: number): WindowCallSite | undefined {
		if (symbol === undefined) return;
		if (symbol.kind === 'bios_function') return importedSoftwareCall(symbol, biosImports.get(symbol.importIndex)!, parameters);
		const target = resolveSymbol(symbol)!;
		return { callee: windows.get(target)!, supplied: { min: parameters, max: parameters },
			targets: [target], targetLive: [], directTarget: target };
	}
	const captureRead = firmwareWindow(captureReadTarget, 1), captureWrite = firmwareWindow(captureWriteTarget, 3);
	const resolver = firmwareWindow(indirectTarget, 2);
	const transfers: WindowCallLowering['transfers'][number][] = [];
	function addTransfer(name: string, instructions: Instruction[], width: number): number {
		for (const instruction of instructions) instruction.inlineCallSites = undefined;
		return bodies.length + transfers.push({ name, instructions, width }) - 1;
	}
	function emitBiosTransfer(row: Instruction, call: WindowCallSite, name: string): void {
		const symbol = call.biosSymbol;
		if (symbol === undefined) return;
		// The local JAL supplies R0. Preserve it and the incoming formals
		// while jumping across ROMs from the first unused register.
		const scratch = call.callee.parameters + 1;
		call.callee.width = Math.max(call.callee.width, scratch + 1);
		const instructions: Instruction[] = [];
		instructions.push(
			{ ...controlInstruction(row, OpCode.LOADK, scratch, 0), symbolicReloc: symbol },
			controlInstruction(row, OpCode.JREG, scratch, 0, RegisterJumpMode.Jump),
		);
		call.directTarget = addTransfer(name, instructions, scratch + 1);
		call.biosSymbol = undefined;
	}
	let indirectTransfer: number | undefined;
	let indirectWidth = 0;
	function emitIndirectTransfer(row: Instruction, caller: Instruction[]): number {
		if (indirectTransfer === undefined) {
			if (resolver === undefined) throw new Error('Indirect call requires the linked BIOS entry resolver.');
			// Use the scratch prefix; incoming pairs start at FirstLocal.
			const scratch = R.OutgoingWork;
			const notClosure = controlInstruction(row, OpCode.JMP, 0, 0);
			const notFunction = controlInstruction(row, OpCode.JMP, 0, 0);
			const systemFunction = controlInstruction(row, OpCode.JMP, 0, 0);
			const instructions = [
				controlInstruction(row, OpCode.KSMI, scratch + 1, ValueTag.Closure),
				controlInstruction(row, OpCode.IEQ, 0, R.CallableTag, scratch + 1),
				notClosure,
				{ ...controlInstruction(row, OpCode.LOAD_MEM_D, scratch, R.Callable, MemoryAccessKind.Word), disp: CLOSURE_CODE_ADDRESS >> 2 },
				controlInstruction(row, OpCode.JREG, scratch, 0, RegisterJumpMode.Jump),
			];
			notClosure.target = instructions.length;
			const auxiliary = scratch + 1, bits = scratch + 2;
			instructions.push(
				controlInstruction(row, OpCode.KSMI, auxiliary, ValueTag.CodeFunction),
				controlInstruction(row, OpCode.IEQ, 0, R.CallableTag, auxiliary),
				notFunction,
				// Ignore the socket bit for the aperture test, but keep it in
				// the address used for the cartridge bus read.
				controlInstruction(row, OpCode.MOV, scratch, R.Callable),
				controlInstruction(row, OpCode.K1, auxiliary, 0),
				controlInstruction(row, OpCode.SHL, bits, scratch, auxiliary),
				controlInstruction(row, OpCode.KSMI, auxiliary, 29),
				controlInstruction(row, OpCode.SHR, bits, bits, auxiliary),
				controlInstruction(row, OpCode.K0, auxiliary, 0),
				controlInstruction(row, OpCode.IEQ, 1, bits, auxiliary),
				systemFunction,
				controlInstruction(row, OpCode.K1, auxiliary, 0),
				controlInstruction(row, OpCode.KSMI, bits, 30),
				controlInstruction(row, OpCode.SHL, auxiliary, auxiliary, bits),
				controlInstruction(row, OpCode.BOR, scratch, scratch, auxiliary),
			);
			systemFunction.target = instructions.length;
			instructions.push(
				{ ...controlInstruction(row, OpCode.LOAD_MEM_D, scratch, scratch, MemoryAccessKind.Word), disp: BLUA32_FUNCTION_CODE_ADDRESS_OFFSET >> 2 },
				controlInstruction(row, OpCode.JREG, scratch, 0, RegisterJumpMode.Jump),
			);
			notFunction.target = instructions.length;
			instructions.push(controlInstruction(row, OpCode.MOV, scratch + 1, R.Callable),
				controlInstruction(row, OpCode.MOV, scratch + 2, R.CallableTag));
			prepareWindowCall(instructions, row, scratch, resolver);
			instructions.push(controlInstruction(row, OpCode.MOV, 0, -scratch, ValueMoveKind.AddBase),
				controlInstruction(row, OpCode.JREG, scratch, 0, RegisterJumpMode.Jump));
			indirectWidth = scratch + resolver.callee.width;
			indirectTransfer = addTransfer('indirect_transfer', instructions, indirectWidth);
		}
		caller.push({ ...controlInstruction(row, OpCode.JAL, R.Link, 0), jumpProtoIndex: indirectTransfer });
		return indirectWidth;
	}
	const closeScope = firmwareWindow(closeTarget, 1);
	const rewrites = new Map<number, WindowBodyLowering>();
	const extents: CallExtent[] = bodies.map((_, proto) => ({ proto, dependencies: [], offsets: [],
		index: -1, lowlink: 0, component: -1, active: false }));
	const functionTag = (target: ProgramCodeFunctionTarget) =>
		(target.kind === 'bios_function' ? biosImports.has(target.importIndex) : windows.has(resolveSymbol(target)!))
			? ValueTag.Integer : ValueTag.CodeFunction;
	const activations = new Map<number, WordActivation>();
	const directFrames = new Map<number, WordFrame>();
	const readsExtras = bodies.map(body => body.instructions.some(readsIncomingTuple));
	// These are language-call ABI dependencies, not the candidate graph
	// for borrowed firmware windows. In particular a callee with a dynamic
	// value constructor still determines its caller's result lanes.
	type FrameNode = StronglyConnectedNode<FrameNode> & { proto: number; dependencies: FrameNode[] };
	const frameNodes: FrameNode[] = bodies.map((_, proto) => ({ proto, dependencies: [], index: -1, lowlink: 0, component: -1, active: false }));
	for (const [callee, sites] of directUses) for (const { caller } of sites)
		if (!windows.has(callee) && !windows.has(caller)) frameNodes[caller].dependencies.push(frameNodes[callee]);
	function allocate(i: number) {
		const body = bodies[i];
		// Hardware entries receive raw operands, not a language caller, but
		// their Lua locals still need physical homes (including in a leaf).
		if (windows.has(i)) {
			if (wordEntries.has(i)) activations.set(i, allocateWordActivation(i, true, true, undefined, true));
			return;
		}
		const uses = directUses.get(i);
		const privateInputs = !body.hardware && exclusive.has(i) && !!uses?.length
			&& uses.every(site => !windows.has(site.caller)
				&& bodies[site.caller].instructions[site.pc].b !== 0);
		const direct = privateInputs && !readsExtras[i];
		const closed = (direct || body.hardware || body.proto.numParams === 0) && !readsExtras[i] && !body.instructions.some(row => row.op === CallOperation.Call && (!row.b || !row.c)
			|| row.op === CallOperation.Return && (!row.b || row.c !== ReturnSource.Registers));
		for (let pc = 0; pc < body.instructions.length; ++pc) {
			const row = body.instructions[pc];
			if (row.op !== CallOperation.Call || row.c === 0) continue;
			const edge = edges.get(i)?.get(pc);
			const values = edge ? sharedWindow(edge)?.values : undefined;
			if (values) { row.directResultTypes = values.results.homeTypes; continue; }
			if (row.callProtoIndex == null) continue;
			if (frameNodes[row.callProtoIndex].component === frameNodes[i].component) continue;
			const callee = directFrames.get(row.callProtoIndex);
			if (callee && (callee.scalarResult !== undefined || callee.resultWire))
				row.directResultTypes = callee.resultTypes;
		}
		let boundedExtras: number | undefined;
		if (privateInputs && readsExtras[i]) {
			boundedExtras = 0;
			for (const site of uses!) boundedExtras = Math.max(boundedExtras,
				decodeValueCount(bodies[site.caller].instructions[site.pc].b, 0) - body.proto.numParams);
		}
		const activation = allocateWordActivation(i, direct, closed, boundedExtras);
		activations.set(i, activation);
		if (direct) directFrames.set(i, activation.frame);
	}
	// Acyclic callers inherit the actual wire type before allocating their
	// own homes. Recursive edges without an established proof remain pairs.
	for (const component of stronglyConnectedComponents(frameNodes)) for (const member of component) allocate(member.proto);
	for (let protoIndex = 0; protoIndex < bodies.length; ++protoIndex) {
		const body = bodies[protoIndex];
		const window = windows.get(protoIndex), callees = edges.get(protoIndex);
		const candidate = candidates.get(protoIndex);
		let tailTransfers = window === undefined || wordEntries.has(protoIndex) ? undefined : candidate!.tailTransfers;
		let lowered = importedSites.get(protoIndex);
		if (callees !== undefined) {
			for (const [pc, edge] of callees) {
				if (tailTransfers?.has(pc)) continue;
				const callee = sharedWindow(edge);
				if (callee === undefined) continue;
				const target = edge.targets[0];
				const instruction = body.instructions[pc];
				// Already-certified, compatible fixed-result entries can retain
				// the issuing link instead of saving it and copying results back.
				if (window !== undefined && !wordEntries.has(protoIndex) && !wordEntries.has(target.protoIndex) && edge.site.tailDefinition >= 0 && instruction.c !== 0
					&& target.component !== candidate!.component && !body.proto.isVararg && !bodies[target.protoIndex].proto.isVararg
					&& window.bias === 1 && callee.bias === 1 && window.placement === callee.placement
					&& window.width >= callee.width && window.max === window.min && callee.min === window.max && callee.max === window.max
					&& sameWindowResults(window, callee)
					&& decodeValueCount(instruction.c, -1) === window.max
					&& callee.placement + callee.parameters + 1 <= MAX_EXT_REGISTER_A) {
					const argumentsPlaced = canPlaceTailArguments(body.instructions, edge.site, callee.parameters);
					const copied = Math.min(callee.parameters, decodeValueCount(instruction.b, 0));
					const rebind = copied + +(copied < callee.parameters);
					// Use the cheaper transfer: the ordinary edge rebases both ways,
					// links, sets Top and returns (including any result/link moves).
					if (argumentsPlaced || rebind + 2 < 5 + (window.max === 0 ? 0 : window.max + 1)) {
						(tailTransfers ??= new Map()).set(pc, { definition: edge.site.tailDefinition, target: target.protoIndex,
							parameters: callee.parameters, directArguments: argumentsPlaced });
						continue;
					}
				}
				(lowered ??= new Map()).set(pc, { callee, supplied: boundCall(edge.site)!, targets: edge.site.targets,
					targetLive: edge.site.targetLive,
					directTarget: edge.targets.length === 1 ? edge.targets[0].protoIndex : undefined });
			}
		}
		for (let pc = 0; pc < body.instructions.length; ++pc) {
			if (body.instructions[pc].softwareCall !== undefined && !lowered?.has(pc))
				throw new Error(`Software call in ${body.id} at instruction ${pc} could not be lowered: ${JSON.stringify(body.instructions[pc].softwareCall)}.`);
			if (body.instructions[pc].op === CallOperation.ReadLink && body.hardware)
				throw new Error(`blua32.fault in ${body.id} requires a physical software entry.`);
		}
		const closes = window === undefined && captureIssuers.has(protoIndex) && body.instructions.some(row =>
			(row.op === OpCode.JMP && row.a !== 0) || row.op === CallOperation.Return);
		if (body.hardware && body.instructions.some(row => row.op === CallOperation.ArgumentCount || row.op === CallOperation.Varargs))
			throw new Error(`Hardware entry ${body.id} has no incoming Lua argument tuple.`);
		const captures = body.instructions.some(row => row.op === CallOperation.ReadCapture || row.op === CallOperation.WriteCapture);
		const operands = closes || captures || (window === undefined || wordEntries.has(protoIndex)) && body.instructions.some(row => row.op === CallOperation.Call)
			? windowOperandFrontiers(body.instructions, body.proto.maxStack, resolveClosure, closes, captures) : undefined;
		const activation = activations.get(protoIndex);
		rewrites.set(protoIndex, lowerWindowBody(body, projections.get(protoIndex), window?.values ? borrowedValues.get(protoIndex) : undefined, functionTag, activation, directFrames.has(protoIndex) ? body.proto.numParams : inputBounds.get(protoIndex)?.min ?? 0, directFrames, protoIndex, functionAddressConstant, window, lowered, callees, signatures.get(protoIndex),
				tailTransfers, closeScope, operands, emitIndirectTransfer, emitBiosTransfer, windows, extents, captureRead, captureWrite, observe));
		activations.delete(protoIndex);
		projections.delete(protoIndex);
	}
	for (const [proto, body] of rewrites) {
		const owner = extents[proto];
		for (const call of body.softwareCalls) for (const target of call.targets) {
			owner.dependencies.push(extents[target]);
			owner.offsets.push(call.baseDelta);
		}
		for (const row of body.instructions) if (row.op === OpCode.JMP && row.jumpProtoIndex !== undefined) {
			owner.dependencies.push(extents[row.jumpProtoIndex]);
			owner.offsets.push(0);
		}
	}
	for (const component of stronglyConnectedComponents(extents)) {
		for (const node of component) {
			const body = rewrites.get(node.proto)!;
			for (let i = 0; i < node.dependencies.length; ++i) {
				const target = node.dependencies[i];
				// Recursive transfers have no finite static high-water mark.
				if (target.component !== node.component)
					body.maxStack = Math.max(body.maxStack, node.offsets[i] + rewrites.get(target.proto)!.maxStack);
			}
		}
	}
	for (const body of rewrites.values()) {
		if (body.extraLaneInstruction) body.extraLaneInstruction.b = body.maxStack;
		// Local firmware entries acquire their complete extent only after the
		// fixed-call graph has been composed. Reserve the entire window before
		// constructor admission can modify allocator state.
		if (body.reserveWindowInstruction)
			body.reserveWindowInstruction.a = body.reserveWindowInstruction.b = body.maxStack - 1;
	}
	return { entries: new Set(windows.keys()), bodies: rewrites, transfers };
}
