import type { StackMapContinuation } from './physical_branch_layout';
import { MemoryOperation, IR_REGISTER_READS, IR_WRITES_A, IR_RK_OPERANDS, TableOperation, ReturnSource, CallOperation, decodeValueCount } from './ir_opcode';
import { IndirectCallEmitter } from './indirect_calls';
import { ValueTag } from '../../../../machine/ts/spec/blua32/value_tag';
import { BLUA32_FUNCTION_CODE_ADDRESS_OFFSET } from '../../../../machine/ts/spec/blua32/image_format';
import { MemoryAccessKind } from '../../../../machine/ts/spec/blua32/memory_access_kind';
import { CLOSURE_CAPTURE_WORDS, CLOSURE_CODE_ADDRESS } from '../../firmware/stock_closure';
import { GuestCallRegister as R } from './call_abi';
import { MAX_DISPLACED_MEMORY_WORD_OFFSET, MAX_EXT_REGISTER_A, RegisterJumpMode, ValueMoveKind } from '../../../../machine/ts/spec/blua32/instruction_format';
import {
	OpCode,
	REGISTER_OPERAND_A, REGISTER_OPERAND_B, REGISTER_OPERAND_C } from '../../../../machine/ts/spec/blua32/opcode';
import { stronglyConnectedComponents, type StronglyConnectedNode } from '../../collections/strongly_connected_components';
import { isJump, isSkipInstruction, rewriteBranchTargets, visitBranchTargets } from './control_flow';
import type { Instruction } from './optimizer';
import { visitInstructionDefs, visitInstructionUses, type ClosureUpvalueResolver } from './optimizer/liveness';
import type { ProgramConstant, ProgramFunctionSymbol, Proto } from './program';
import type { ProgramCodeFunctionTarget } from './program_object';
import { MAX_ABX_REGISTER_A } from './wide_integer';
import { controlInstruction, emitPhysicalValuePair } from './window_instructions';
import { createWindowCallTargetProof } from './window_call_targets';
import { lowerWindowVararg, windowVarargRange, WINDOW_VARARG_SCRATCH_WORDS } from './window_varargs';
import { windowOperandFrontiers, type WindowOperandPlan } from './window_operands';
import { emitOpenTupleEnd, type OpenTupleEnd } from './open_tuple';

type Body = { reserveWindow?: boolean; hardware: boolean; id: string; constants: readonly ProgramConstant[]; proto: Proto; instructions: readonly Instruction[] };
type CallSite = { caller: number; instruction: number; producer: number; targets: readonly number[]; targetLive: readonly number[];
	tailDefinition: number };
type ResultRange = { min: number; max: number };
type BodyReturns = ResultRange & {
	forwarded: number[]; suffixes: Map<number, number>; readsArgumentCount: boolean; variadic: boolean; hasOpenVararg: boolean;
};
type WindowLayout = ResultRange & {
	width: number; sealed: boolean; bias: number; parameters: number; extras: ResultRange; scratch: number;
	argumentCountSlot: number; argumentCount: number; discardResults: boolean; publishesCount: boolean; placement: number;
};
type WindowCall = { callee: WindowLayout; supplied: ResultRange; directTarget?: number };
type WindowCallSite = WindowCall & {
	targets: readonly number[]; targetLive: readonly number[];
	biosTarget?: ProgramFunctionSymbol & { width: number };
	biosSymbol?: ProgramCodeFunctionTarget;
	zeroLastFormal?: true;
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

// A binding's prototype is an expression operand. Its other two firmware
// operands come from the issuing activation, after register allocation.
function firmwareArgumentCount(row: Instruction): number {
	return row.boundFunctionProto !== undefined || row.unknownFunctionBinding ? 4 : decodeValueCount(row.b, 0);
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
		if (instruction.boundFunctionProto !== undefined || instruction.unknownFunctionBinding) return;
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

function markRegister(registers: Set<number>, register: number): void {
	registers.add(register);
}

/** Prove the materialized Function value is consumed only by the direct call. */
function directCallAfterLoad(instructions: readonly Instruction[], maxStack: number, start: number,
	entries: ReadonlySet<number>, resolveClosure: ClosureUpvalueResolver): number {
	if (start > 0 && isSkipInstruction(instructions[start - 1])) return -1;
	const register = instructions[start].a;
	const registers = new Set<number>();
	for (let i = start + 1; i < instructions.length; ++i) {
		const instruction = instructions[i];
		if (entries.has(i) || isSkipInstruction(instructions[i - 1])) return -1;
		if (instruction.op === CallOperation.Call && instruction.a === register) return i;
		if (isJump(instruction) || instruction.op === OpCode.JREG || instruction.op === CallOperation.Return
			|| instruction.op === OpCode.HALT || instruction.op === OpCode.RFE) return -1;
		registers.clear();
		visitInstructionUses(instruction, maxStack - 1, resolveClosure, registers, markRegister);
		visitInstructionDefs(instruction, maxStack - 1, registers, markRegister);
		// A call truncates the suffix even when it discards all results.
		if (registers.has(register) || (instruction.op === CallOperation.Call && instruction.a <= register)) return -1;
	}
	return -1;
}

function shiftWindowRegisters(instruction: Instruction, bias: number): Instruction {
	if (instruction.op < 0) return { ...instruction, a: instruction.a + bias };
	if (instruction.op === OpCode.MOV) {
		const mode = instruction.c;
		const hasA = mode !== ValueMoveKind.AddBase && mode !== ValueMoveKind.SetBase;
		const hasB = mode !== ValueMoveKind.ReadBase && mode !== ValueMoveKind.AddBase;
		return { ...instruction, a: instruction.a + (hasA ? bias : 0), b: instruction.b + (hasB ? bias : 0) };
	}
	if (instruction.op === OpCode.JREG)
		return { ...instruction, a: instruction.a + bias, b: instruction.b + (instruction.c === RegisterJumpMode.Link ? bias : 0) };
	const reads = IR_REGISTER_READS[instruction.op];
	const a = (reads & REGISTER_OPERAND_A) !== 0 || IR_WRITES_A[instruction.op] !== 0
		|| instruction.op === OpCode.STORE_MEM_WORDS || instruction.op === OpCode.STORE_MEM_WORDS_D
		|| instruction.op === OpCode.JMP && instruction.a !== 0 || instruction.op === OpCode.LOADNIL ? instruction.a + bias : instruction.a;
	const b = (reads & REGISTER_OPERAND_B) !== 0 && instruction.b >= 0 ? instruction.b + bias : instruction.b;
	const c = (reads & REGISTER_OPERAND_C) !== 0 && instruction.c >= 0 ? instruction.c + bias : instruction.c;
	return { ...instruction, a, b, c, rkMask: instruction.rkMask | IR_RK_OPERANDS[instruction.op] };
}

function emitPairReadResult(rows: Instruction[], origin: Instruction, address: number): void {
	const selection = origin.softwarePairSelection;
	if (selection === 'address') {
		if (origin.a !== address) rows.push(controlInstruction(origin, OpCode.MOV, origin.a, address));
	} else if (selection !== undefined) {
		rows.push({ ...controlInstruction(origin, OpCode.LOAD_MEM_D, origin.a, address, MemoryAccessKind.Word), disp: selection >> 2 });
	} else rows.push(controlInstruction(origin, OpCode.LOAD_MEM, origin.a, address, MemoryAccessKind.Value));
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

function lowerWindowBody(body: Body, protoIndex: number, functionAddressConstant: (proto: number) => number, entry: WindowLayout | undefined,
	callees: ReadonlyMap<number, WindowCallSite> | undefined, returns: BodyReturns | undefined,
	tailTransfers: ReadonlyMap<number, TailTransfer> | undefined, assignment: WindowCallSite | undefined,
	plainAssignment: WindowCallSite | undefined,
	closeScope: WindowCallSite | undefined, indexTable: WindowCallSite | undefined, operands: WindowOperandPlan | undefined,
	indirect: (row: Instruction, instructions: Instruction[]) => number,
	biosTransfer: (row: Instruction, call: WindowCallSite, name: string) => void, windows: ReadonlyMap<number, WindowLayout>, readsIncoming: readonly boolean[], extents: CallExtent[], captureRead: WindowCallSite | undefined, captureWrite: WindowCallSite | undefined): WindowBodyLowering {
	const instructions: Instruction[] = [], origins: number[] = [], starts = new Array<number>(body.instructions.length + 1);
	const branches: Instruction[] = [];
	const softwareCalls: WindowBodyLowering['softwareCalls'][number][] = [];
	const linkSlots: WindowBodyLowering['linkSlots'][number][] = [];
	const placement = entry?.placement ?? 0;
	const registerBias = entry === undefined ? 0 : entry.bias + placement;
	const tailTargetLoads = tailTransfers === undefined ? undefined
		: new Set(Array.from(tailTransfers.values(), site => site.definition));
	let tailArgumentRegisters: Map<number, number> | undefined;
	if (tailTransfers !== undefined) for (const [pc, tail] of tailTransfers) {
		if (!tail.directArguments) continue;
		const registers = tailArgumentRegisters ??= new Map();
		for (let formal = 0; formal < tail.parameters; ++formal) registers.set(pc - tail.parameters + formal, formal);
	}
	const needsCallHeader = !body.hardware || body.instructions.some((row, pc) =>
		row.op === CallOperation.Call && !callees?.has(pc) || row.op === CallOperation.Varargs
		|| operands?.frontiers.has(pc) && (row.op === TableOperation.Get || row.op === TableOperation.GetInteger || row.op === TableOperation.GetField
			|| row.op === TableOperation.Set || row.op === TableOperation.SetInteger || row.op === TableOperation.SetField));
	const generalBias = entry === undefined && needsCallHeader ? R.FirstLocal : 0;
	let preflight: Instruction | undefined;
	if (body.reserveWindow) {
		// A self-copy preserves even noncanonical words/tags. The register
		// extent check happens before any allocator state is read or written.
		preflight = controlInstruction(body.instructions[0], OpCode.MOV, 0, 0);
		instructions.push(preflight);
		origins.push(0);
	}
	if (generalBias !== 0 && body.proto.numParams > 0) {
		const origin = body.instructions[0];
		if (body.hardware) for (let p = body.proto.numParams - 1; p >= 0; --p)
			instructions.push(controlInstruction(origin, OpCode.MOV, generalBias + p, p));
		else new IndirectCallEmitter(instructions, origin).arguments(generalBias, 0, body.proto.numParams);
		for (let pc = 0; pc < instructions.length; ++pc) origins.push(0);
	}
	function invoke(row: Instruction, base: number, supplied: number, requested: number, openEnd?: OpenTupleEnd) {
		const target = row.op === CallOperation.Call ? row.callProtoIndex : undefined;
		const direct = target != null && !windows.has(target);
		const width = new IndirectCallEmitter(instructions, row).invoke(base, supplied, requested, () => {
			if (direct) {
				if (supplied >= 0) {
					extents[protoIndex].dependencies.push(extents[target]);
					extents[protoIndex].offsets.push(base + 1 + supplied);
				}
				instructions.push({ ...controlInstruction(row, OpCode.JAL, R.Link, 0), jumpProtoIndex: target });
				return 0;
			}
			return indirect(row, instructions);
		}, direct, !direct || readsIncoming[target], functionAddressConstant(protoIndex), openEnd);
		maxStack = Math.max(maxStack, width);
		return requested < 0 ? IndirectCallEmitter.openEnd : undefined;
	}
	function finish(row: Instruction, openEnd?: OpenTupleEnd) {
		if (!body.hardware) new IndirectCallEmitter(instructions, row).ret(row, body.proto.numParams, openEnd);
		else {
			const halt = instructions.length;
			instructions.push(controlInstruction(row, OpCode.HALT, 0, 0), { ...controlInstruction(row, OpCode.JMP, 0, 0), target: halt });
		}
	}
	let maxStack = entry === undefined ? body.proto.maxStack + generalBias : entry.width + placement;
	if (placement !== 0) linkSlots.push({ instruction: 0, slot: placement });
	// An open producer hands its tuple end to the next instruction only.
	let openEnd: OpenTupleEnd | undefined;
	let pairScratch: number | undefined;
	for (let i = 0; i < body.instructions.length; ++i) {
		const incomingEnd = openEnd;
		openEnd = undefined;
		const instruction = generalBias ? shiftWindowRegisters(body.instructions[i], generalBias) : body.instructions[i];
		const tail = tailTransfers?.get(i), tailReturn = tailTransfers?.get(i - 1);
		const tailArgument = tailArgumentRegisters?.get(i);
		const rawBase = operands?.frontiers.get(i);
		const operandBase = rawBase === undefined ? undefined : rawBase + generalBias;
		starts[i] = instructions.length;
		const capture = instruction.op === CallOperation.ReadCapture || instruction.op === CallOperation.WriteCapture;
		if ((operandBase !== undefined || instruction.op < 0 || capture || instruction.op === MemoryOperation.CopyPair) && i !== 0 && isSkipInstruction(body.instructions[i - 1])) {
			// The hardware skips one instruction, not the logical operation.
			instructions.push({ ...controlInstruction(instruction, OpCode.JMP, 0, 0), target: instructions.length + 2 });
			const skip = { ...controlInstruction(instruction, OpCode.JMP, 0, 0), target: i + 1 };
			instructions.push(skip);
			branches.push(skip);
		}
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
			const base = read ? Math.max(operandBase!, instruction.a) : operandBase!;
			const cell = base + 1;
			const offset = (CLOSURE_CAPTURE_WORDS >> 2) + instruction.b;
			if (offset <= MAX_DISPLACED_MEMORY_WORD_OFFSET) {
				instructions.push({ ...controlInstruction(instruction, OpCode.LOAD_MEM_D, cell, R.Closure, MemoryAccessKind.Word), disp: offset });
			} else {
				instructions.push(controlInstruction(instruction, OpCode.KSMI, R.Index, offset << 2),
					controlInstruction(instruction, OpCode.MOV, cell, R.Closure),
					controlInstruction(instruction, OpCode.ADD, cell, cell, R.Index),
					controlInstruction(instruction, OpCode.LOAD_MEM, cell, cell, MemoryAccessKind.Word));
			}
			if (!read) instructions.push(
				controlInstruction(instruction, OpCode.MOV, base + 2, instruction.a, ValueMoveKind.Payload),
				controlInstruction(instruction, OpCode.MOV, base + 3, instruction.a, ValueMoveKind.Tag));
			const jump = prepareWindowCall(instructions, instruction, base, call);
			const displacement = base - call.callee.placement;
			if (displacement !== 0) instructions.push(controlInstruction(instruction, OpCode.MOV, 0, -displacement, ValueMoveKind.AddBase));
			if (read) emitPairReadResult(instructions, instruction, base);
			softwareCalls.push({ origin: i, start: starts[i], jump, end: instructions.length, baseDelta: displacement,
				targets: call.targets, targetLive: call.targetLive, biosTarget: call.biosTarget });
			maxStack = Math.max(maxStack, callWindowEnd(base, +read, call));
		} else if (operandBase !== undefined && instruction.op === CallOperation.Return
			&& instruction.b === 0 && instruction.c === ReturnSource.Registers) {
			// The open end belongs to the producer, not to the static register allocator.
			// Keep both its tuple and the open cells below the firmware's borrowed window.
			const close = closeScope!;
			emitOpenTupleEnd(instructions, instruction, R.OutgoingWork, incomingEnd);
			instructions.push(controlInstruction(instruction, OpCode.KSMI, R.Index, operandBase),
				controlInstruction(instruction, OpCode.ILT, 1, R.Index, R.OutgoingWork),
				controlInstruction(instruction, OpCode.MOV, R.Index, R.OutgoingWork),
				controlInstruction(instruction, OpCode.MOV, R.Source, 0, ValueMoveKind.ReadBase),
				controlInstruction(instruction, OpCode.MOV, R.Index, R.Source, ValueMoveKind.WriteIndexed),
				controlInstruction(instruction, OpCode.ADD, R.Index, R.Index, R.Source),
				controlInstruction(instruction, OpCode.MOV, 0, R.Index, ValueMoveKind.SetBase),
				controlInstruction(instruction, OpCode.MOV, 2, 0));
			prepareWindowCall(instructions, instruction, 1, close);
			instructions.push(controlInstruction(instruction, OpCode.MOV, 0, -1, ValueMoveKind.AddBase),
				controlInstruction(instruction, OpCode.MOV, 0, 0, ValueMoveKind.SetBase));
			finish(instruction, { register: R.OutgoingWork });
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
			else finish(transfer);
			maxStack = Math.max(maxStack, callWindowEnd(operandBase, 0, call));
		} else if (operandBase !== undefined && (instruction.op === TableOperation.Get || instruction.op === TableOperation.GetInteger
			|| instruction.op === TableOperation.GetField)) {
			const call = indexTable!;
			biosTransfer(instruction, call, 'table_read_transfer');
			const immediate = instruction.op === TableOperation.GetInteger;
			const key = instruction.op === TableOperation.GetField ? -1 - instruction.c : instruction.c;
			// The caller's original operands remain roots below the borrowed window.
			const base = Math.max(operandBase, instruction.a, instruction.b + 1, immediate ? 0 : key + 1);
			if (!windowFitsAt(base, 1, call)) throw new Error('Table lookup has no encodable BIOS call window.');
			const start = instructions.length;
			emitPhysicalValuePair(instructions, instruction, base + 1, instruction.b);
			if (immediate) {
				instructions.push(controlInstruction(instruction, OpCode.KSMI, base + 3, key),
					controlInstruction(instruction, OpCode.KSMI, base + 4, ValueTag.Integer));
			} else emitPhysicalValuePair(instructions, instruction, base + 3, key);
			const jump = prepareWindowCall(instructions, instruction, base, call);
			const placement = call.callee.placement, displacement = base - placement;
			if (displacement !== 0) instructions.push(controlInstruction(instruction, OpCode.MOV, 0, -displacement, ValueMoveKind.AddBase));
			softwareCalls.push({ origin: i, start, jump, end: instructions.length, baseDelta: displacement,
				targets: call.targets, targetLive: call.targetLive, biosTarget: call.biosTarget });
			emitPairReadResult(instructions, instruction, base);
			maxStack = Math.max(maxStack, callWindowEnd(base, 1, call), base + 5);
		} else if (operandBase !== undefined) {
			const growth = instruction.fieldGrowthSlots ?? 0;
			const extra = instruction.freshReceiver ? ~growth : growth;
			const call = extra === 0 && plainAssignment !== undefined ? plainAssignment : assignment!;
			biosTransfer(instruction, call, call.zeroLastFormal ? 'table_write_plain_transfer' : 'table_write_transfer');
			const immediate = instruction.op === TableOperation.SetInteger;
			const key = instruction.op === TableOperation.SetField ? -1 - instruction.b : instruction.b;
			const base = Math.max(operandBase, instruction.a + 1, immediate ? 0 : key + 1, instruction.c + 1);
			if (!windowFitsAt(base, 0, call)) throw new Error('Table assignment has no encodable BIOS call window.');
			const start = instructions.length;
			emitPhysicalValuePair(instructions, instruction, base + 1, instruction.a);
			if (immediate) {
				instructions.push(controlInstruction(instruction, OpCode.KSMI, base + 3, key),
					controlInstruction(instruction, OpCode.KSMI, base + 4, ValueTag.Integer));
			} else emitPhysicalValuePair(instructions, instruction, base + 3, key);
			emitPhysicalValuePair(instructions, instruction, base + 5, instruction.c);
			if (!call.zeroLastFormal)
				instructions.push(controlInstruction(instruction, extra === 0 ? OpCode.K0 : OpCode.KSMI, base + 7, extra));
			const jump = prepareWindowCall(instructions, instruction, base, call);
			const displacement = base - call.callee.placement;
			if (displacement !== 0) instructions.push(controlInstruction(instruction, OpCode.MOV, 0, -displacement, ValueMoveKind.AddBase));
			softwareCalls.push({ origin: i, start, jump, end: instructions.length, baseDelta: displacement,
				targets: call.targets, targetLive: call.targetLive, biosTarget: call.biosTarget });
			maxStack = Math.max(maxStack, callWindowEnd(base, 0, call));
		} else if (entry !== undefined && tailTargetLoads?.has(i)) {
			// Define the outgoing lane without materializing the now-unused function address.
			instructions.push(controlInstruction(instruction, OpCode.KNIL, instruction.a + registerBias, 0));
		} else if (tailArgument !== undefined) {
			if (instruction.op === OpCode.MOV && instruction.b === tailArgument) continue;
			instructions.push(shiftWindowRegisters({ ...instruction, a: tailArgument }, registerBias));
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
		} else if (instruction.op === CallOperation.ReadLink) {
			instructions.push(controlInstruction(instruction, OpCode.MOV, instruction.a + registerBias, entry === undefined ? R.Link : placement));
		} else if (entry !== undefined && (instruction.op === CallOperation.ArgumentCount || instruction.op === CallOperation.Varargs)) {
			openEnd = lowerWindowVararg(instructions, instruction, entry, linkSlots);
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
			if (call === undefined && instruction.op === CallOperation.Return) finish(instruction, incomingEnd);
			else if (call === undefined && instruction.op === CallOperation.Call)
				openEnd = invoke(instruction, instruction.a + registerBias, decodeValueCount(instruction.b, -1), decodeValueCount(instruction.c, -1), incomingEnd);
			else if (instruction.op === CallOperation.Varargs) {
				const requested = decodeValueCount(instruction.b, -1);
				new IndirectCallEmitter(instructions, instruction).arguments(instruction.a, body.proto.numParams, requested);
				if (requested < 0) openEnd = IndirectCallEmitter.openEnd;
			}
			else if (instruction.op === CallOperation.ArgumentCount)
				instructions.push(controlInstruction(instruction, OpCode.MOV, instruction.a, R.Count));
			else if (call === undefined) {
				const lower = registerBias === 0 ? { ...instruction } : shiftWindowRegisters(instruction, registerBias);
				instructions.push(lower);
				if (isJump(lower) || (lower.op === OpCode.JREG && lower.branchTargets !== undefined)) branches.push(lower);
			} else {
				const { callee } = call;
				const base = instruction.a + registerBias;
				const wanted = decodeValueCount(instruction.c, -1);
				const bindsFunction = instruction.boundFunctionProto !== undefined || instruction.unknownFunctionBinding;
				if (bindsFunction) {
					instructions.push(controlInstruction(instruction, OpCode.MOV, base + 3, 0, ValueMoveKind.ReadBase),
						controlInstruction(instruction, OpCode.KSMI, base + 4, generalBias),
						controlInstruction(instruction, OpCode.ADD, base + 3, base + 3, base + 4),
						body.hardware ? controlInstruction(instruction, OpCode.K0, base + 4, 0)
							: controlInstruction(instruction, OpCode.MOV, base + 4, R.Closure));
				}
				const jump = prepareWindowCall(instructions, instruction, base, call, incomingEnd);
				const placement = callee.placement;
				if (wanted !== -1 && wanted > callee.max)
					instructions.push(controlInstruction(instruction, OpCode.LOADNIL, placement + callee.max, wanted - callee.max));
				const displacement = base - placement;
				if (displacement !== 0) instructions.push(controlInstruction(instruction, OpCode.MOV, 0, -displacement, ValueMoveKind.AddBase));
				if ((bindsFunction || instruction.tableConstructor) && wanted !== 0)
					instructions.push(controlInstruction(instruction, OpCode.LOAD_MEM, base, base, MemoryAccessKind.Value));
				if (wanted === -1 && callee.publishesCount) {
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
				if (entry === undefined) maxStack = Math.max(maxStack, callWindowEnd(base, wanted, call));
			}
		}
		// A transfer whose operands are already in place emits no instruction.
		const first = instructions[starts[i]];
		if (first !== undefined) {
			first.statementRange = instruction.statementRange;
			first.resumeRange = instruction.resumeRange;
			first.resumeId = instruction.resumeId;
		}
		for (let written = starts[i]; written < instructions.length; ++written) origins.push(i);
	}
	starts[body.instructions.length] = instructions.length;
	if (preflight) preflight.a = preflight.b = (entry ? placement + entry.width : maxStack) - 1;
	for (const instruction of branches) rewriteBranchTargets(instruction, index => starts[index]);
	return { instructions, origins, starts, maxStack, registerBias: registerBias + generalBias, softwareEntry: entry !== undefined, softwareCalls, linkSlots };
}

/**
 * A software-only entry has one physical body. An address escape or one
 * unmatched calling convention keeps the whole symbol in the language ABI.
 */
export function lowerWindowCalls(bodies: readonly Body[], staticProtos: ReadonlySet<number>, escaped: ReadonlySet<number>,
	resolveSymbol: (target: ProgramCodeFunctionTarget) => number | undefined, resolveClosure: ClosureUpvalueResolver,
	functionAddressConstant: (proto: number) => number, externalResults: ReadonlyMap<number, number>,
	biosImports: ReadonlyMap<number, ProgramFunctionSymbol>,
	assignmentTarget?: ProgramCodeFunctionTarget, closeTarget?: ProgramCodeFunctionTarget, indexTarget?: ProgramCodeFunctionTarget, indirectTarget?: ProgramCodeFunctionTarget, captureReadTarget?: ProgramCodeFunctionTarget, captureWriteTarget?: ProgramCodeFunctionTarget): WindowCallLowering {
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
	for (let caller = 0; caller < bodies.length; ++caller) {
		const { proto, instructions } = bodies[caller];
		let entries: Set<number> | undefined;
		let proveFiniteCall: ReturnType<typeof createWindowCallTargetProof> | undefined;
		let found: Set<number> | undefined;
		const opensCaptures = instructions.some(instruction => instruction.boundFunctionProto !== undefined || instruction.unknownFunctionBinding);
		if (opensCaptures && closeTarget !== undefined && instructions.some(row =>
			row.unknownFunctionBinding || (row.boundFunctionProto !== undefined && resolveClosure(row.boundFunctionProto).some(cell => cell.inStack))))
			captureIssuers.add(caller);
		for (let i = 0; i < instructions.length; ++i) {
			const required = instructions[i].softwareCall;
			const target = required ?? instructions[i].symbolicReloc;
			if (target === undefined) continue;
			const callee = resolveSymbol(target);
			const imported = target.kind === 'bios_function' ? biosImports.get(target.importIndex) : undefined;
			if (imported === undefined && (callee === undefined || !signatures.has(callee))) continue;
			if (entries === undefined) {
				entries = new Set();
				for (const instruction of instructions) visitBranchTargets(instruction, entry => entries!.add(entry));
			}
			let call = required !== undefined ? i : opensCaptures && imported === undefined && !externalResults.has(callee!)
				? -1 : directCallAfterLoad(instructions, proto.maxStack, i, entries, resolveClosure);
			if (imported !== undefined) {
				if (call < 0 || instructions[call].b === 0 || instructions[call].c === 0)
					throw new Error(`Software import '${imported.path}:${imported.exportPathKey}' requires a fixed direct call.`);
				let byPc = importedSites.get(caller);
				if (byPc === undefined) importedSites.set(caller, byPc = new Map());
				const external = importedSoftwareCall(target, imported, firmwareArgumentCount(instructions[call]));
				if (!windowFitsAt(instructions[call].a, decodeValueCount(instructions[call].c, -1), external))
					throw new Error(`Software import '${imported.path}:${imported.exportPathKey}' has no encodable call window.`);
				byPc.set(call, external);
				continue;
			}
			const direct = call !== -1;
			let targets: readonly number[] = [callee!];
			let targetLive: readonly number[] = [];
			if (call === -1 && !opensCaptures) {
				proveFiniteCall ??= createWindowCallTargetProof(instructions, proto.maxStack, resolveClosure);
				const choice = proveFiniteCall(i);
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
	const candidates = new Map<number, WindowCandidate>();
	const edges = new Map<number, Map<number, CallEdge>>();
	for (const [protoIndex, returns] of signatures) {
		if (!sites.has(protoIndex)) {
			if (!externalResults.has(protoIndex)) continue;
			sites.set(protoIndex, []);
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
		if (!candidates.has(proto)) throw new Error(`Software entry ${proto} has an unsupported use as a Function value.`);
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
			const count = firmwareArgumentCount(call);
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
	function sharedWindow(edge: CallEdge): WindowLayout | undefined {
		const first = windows.get(edge.targets[0].protoIndex);
		if (first === undefined) return;
		let width = first.width;
		for (let index = 1; index < edge.targets.length; ++index) {
			const other = windows.get(edge.targets[index].protoIndex);
			if (other === undefined || other.min !== first.min || other.max !== first.max || other.bias !== first.bias
				|| other.parameters !== first.parameters || other.argumentCountSlot !== first.argumentCountSlot) return;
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
				const { a, c } = instructions[pc], base = a + bias, wanted = decodeValueCount(c, -1);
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
			discardResults, publishesCount, placement: 0 };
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
		if (width > MAX_EXT_REGISTER_A + 1) return;
		window.width = width;
		return window;
	}
	certify: for (const component of components) {
		const candidate = component[0];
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
	for (const { protoIndex, dependencies } of candidates.values()) {
		if (!windows.has(protoIndex)) {
			unavailable.push(protoIndex);
			continue;
		}
		for (const dependency of dependencies) requireWindow(protoIndex, dependency.protoIndex);
		for (const site of sites.get(protoIndex)!) {
			for (const target of site.targets) if (target !== protoIndex) requireWindow(protoIndex, target);
			if (site.producer === -1) continue;
			const producer = bodies[site.caller].instructions[site.producer];
			if (producer.op === CallOperation.Varargs) requireWindow(protoIndex, site.caller);
			else for (const target of edges.get(site.caller)!.get(site.producer)!.targets)
				requireWindow(protoIndex, target.protoIndex);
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
		if (call.zeroLastFormal) instructions.push(controlInstruction(row, OpCode.K0, scratch - 1, 0));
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
			// The child owns the lanes above its header. The caller's argument
			// tuple is below the child basis, and the original link stays in R0.
			const scratch = R.CallerFunction + 1;
			const notClosure = controlInstruction(row, OpCode.JMP, 0, 0);
			const notFunction = controlInstruction(row, OpCode.JMP, 0, 0);
			const systemFunction = controlInstruction(row, OpCode.JMP, 0, 0);
			const instructions = [
				// The arguments end immediately below this basis, even
				// when the caller forwarded an open tuple.
				controlInstruction(row, OpCode.MOV, scratch, 0, ValueMoveKind.ReadBase),
				controlInstruction(row, OpCode.SUB, R.First, scratch, R.Count),
				controlInstruction(row, OpCode.KSMI, scratch + 1, ValueTag.Closure),
				controlInstruction(row, OpCode.IEQ, 0, R.ClosureTag, scratch + 1),
				notClosure,
				{ ...controlInstruction(row, OpCode.LOAD_MEM_D, scratch, R.Closure, MemoryAccessKind.Word), disp: CLOSURE_CODE_ADDRESS >> 2 },
				controlInstruction(row, OpCode.JREG, scratch, 0, RegisterJumpMode.Jump),
			];
			notClosure.target = instructions.length;
			const auxiliary = scratch + 1, bits = scratch + 2;
			instructions.push(
				controlInstruction(row, OpCode.KSMI, auxiliary, ValueTag.CodeFunction),
				controlInstruction(row, OpCode.IEQ, 0, R.ClosureTag, auxiliary),
				notFunction,
				// Ignore the socket bit for the aperture test, but keep it in
				// the address used for the cartridge bus read.
				controlInstruction(row, OpCode.MOV, scratch, R.Closure),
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
			instructions.push(controlInstruction(row, OpCode.MOV, scratch + 1, R.Closure),
				controlInstruction(row, OpCode.MOV, scratch + 2, R.ClosureTag));
			prepareWindowCall(instructions, row, scratch, resolver);
			instructions.push(controlInstruction(row, OpCode.MOV, 0, -scratch, ValueMoveKind.AddBase),
				controlInstruction(row, OpCode.JREG, scratch, 0, RegisterJumpMode.Jump));
			indirectWidth = scratch + resolver.callee.width;
			indirectTransfer = addTransfer('indirect_transfer', instructions, indirectWidth);
		}
		caller.push({ ...controlInstruction(row, OpCode.JAL, R.Link, 0), jumpProtoIndex: indirectTransfer });
		return indirectWidth;
	}
	const indexTable = firmwareWindow(indexTarget, 4);
	const assignment = firmwareWindow(assignmentTarget, 7);
	const plainAssignment: WindowCallSite | undefined = assignment?.biosSymbol === undefined ? undefined
		: { ...assignment, zeroLastFormal: true };
	const closeScope = firmwareWindow(closeTarget, 1);
	// The general ABI still accepts calls through unknown values. A direct
	// fixed call can omit the incoming tuple when its target never reads it.
	const readsIncoming = bodies.map(body => body.hardware || body.proto.numParams !== 0 || body.instructions.some(row =>
		row.op === CallOperation.ArgumentCount || row.op === CallOperation.Varargs
		|| row.op === OpCode.SVC && row.resumableSupervisorCall && !row.inlineSupervisorWindow
		|| row.op === CallOperation.Return && row.c === ReturnSource.ExtraArguments));
	const rewrites = new Map<number, WindowBodyLowering>();
	const extents: CallExtent[] = bodies.map((_, proto) => ({ proto, dependencies: [], offsets: [],
		index: -1, lowlink: 0, component: -1, active: false }));
	for (let protoIndex = 0; protoIndex < bodies.length; ++protoIndex) {
		const body = bodies[protoIndex];
		const window = windows.get(protoIndex), callees = edges.get(protoIndex);
		const candidate = candidates.get(protoIndex);
		let tailTransfers = window === undefined ? undefined : candidate!.tailTransfers;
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
				if (window !== undefined && edge.site.tailDefinition >= 0 && instruction.c !== 0
					&& target.component !== candidate!.component && !body.proto.isVararg && !bodies[target.protoIndex].proto.isVararg
					&& window.bias === 1 && callee.bias === 1 && window.placement === callee.placement
					&& window.width >= callee.width && window.max === window.min && callee.min === window.max && callee.max === window.max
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
				(lowered ??= new Map()).set(pc, { callee, supplied: argumentBounds.get(edge.site)!, targets: edge.site.targets,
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
		const stores = assignment !== undefined && body.instructions.some(row =>
			row.op === TableOperation.Set || row.op === TableOperation.SetInteger || row.op === TableOperation.SetField);
		const closes = window === undefined && captureIssuers.has(protoIndex) && body.instructions.some(row =>
			(row.op === OpCode.JMP && row.a !== 0) || row.op === CallOperation.Return);
		const reads = indexTable !== undefined && body.instructions.some(row =>
			row.op === TableOperation.Get || row.op === TableOperation.GetInteger || row.op === TableOperation.GetField);
		if (body.hardware && body.instructions.some(row => row.op === CallOperation.ArgumentCount || row.op === CallOperation.Varargs))
			throw new Error(`Hardware entry ${body.id} has no incoming Lua argument tuple.`);
		const captures = body.instructions.some(row => row.op === CallOperation.ReadCapture || row.op === CallOperation.WriteCapture);
		const operands = reads || stores || closes || captures
			? windowOperandFrontiers(body.instructions, body.proto.maxStack, resolveClosure, stores, closes, reads, captures) : undefined;
		rewrites.set(protoIndex, lowerWindowBody(body, protoIndex, functionAddressConstant, window, lowered, signatures.get(protoIndex),
				tailTransfers, assignment, plainAssignment, closeScope, indexTable, operands, emitIndirectTransfer, emitBiosTransfer, windows, readsIncoming, extents, captureRead, captureWrite));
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
	return { entries: new Set(windows.keys()), bodies: rewrites, transfers };
}
