import { ValueMoveKind, RegisterJumpMode } from '../../../../../machine/ts/spec/blua32/instruction_format';
import { IR_REGISTER_READS, IR_WRITES_A, IR_RK_OPERANDS, ReturnSource, CallOperation, decodeValueCount } from '../ir_opcode';
import {
	OpCode,
	REGISTER_OPERAND_A, REGISTER_OPERAND_B, REGISTER_OPERAND_C } from '../../../../../machine/ts/spec/blua32/opcode';
import type { Instruction } from './index';
import { SsaValueType, WordValueWidth, wordValueWidth } from './value_types';
import {
	computeInstructionLivenessAt, visitInstructionDefs, visitInstructionOpenUpvalueRegisters,
	type ClosureUpvalueResolver,
} from './liveness';

export type FrameSlotAllocation = {
	slots: Int32Array;
	instructions: Instruction[];
	maxStack: number;
};

function pinSlot(pinned: Uint8Array, register: number): void {
	pinned[register] = 1;
}

type IntervalEnds = {
	start: Int32Array;
	end: Int32Array;
	at: number;
};

function markInterval(ends: IntervalEnds, register: number): void {
	if (ends.at < ends.start[register]) ends.start[register] = ends.at;
	if (ends.at > ends.end[register]) ends.end[register] = ends.at;
}

/**
 * Keep the calling convention and captured cells in place. Ordinary slots
 * can share a location when their lifetimes do not intersect on any path.
 * Instruction reads and writes occupy distinct positions: the destination
 * can overwrite a scalar source after its final read.
 */
export function allocateFrameSlots(
	instructions: Instruction[],
	maxStack: number,
	numParams: number,
	resolveClosure: ClosureUpvalueResolver,
	homeTypes?: Uint16Array,
): FrameSlotAllocation | undefined {
	if (maxStack <= numParams || maxStack < 2) return undefined;
	const pinned = new Uint8Array(maxStack);
	// A set boundary requires this slot to follow its predecessor. Overlapping
	// operand vectors therefore form one ordered run, not fixed absolute slots.
	const joined = new Uint8Array(maxStack);
	let openBase = maxStack;
	for (const instruction of instructions) {
		if (instruction.unknownFunctionBinding) return undefined;
		const { op, a, b, c } = instruction;
		switch (op) {
			case CallOperation.Call:
				if (b === 0 || c === 0) openBase = Math.min(openBase, a);
				if (b !== 1 || c !== 1) joined.fill(1, a + 1 - (instruction.borrowedPairs ?? 0), a + Math.max(1 + decodeValueCount(b, 0), decodeValueCount(c, 0)));
				visitInstructionOpenUpvalueRegisters(instruction, maxStack - 1, resolveClosure, pinned, pinSlot);
				break;
			case OpCode.SVC:
				// The saved context exposes the contiguous operand window.
				if (b > 1) joined.fill(1, a + 1, a + b);
				break;
			case CallOperation.Varargs:
				if (b === 0) openBase = Math.min(openBase, a);
				joined.fill(1, a + 1, a + Math.max(1, decodeValueCount(b, 0)));
				break;
			case CallOperation.Return:
				if (c === ReturnSource.ExtraArguments) break;
				if (b === 0) openBase = Math.min(openBase, a);
				if (b !== 2) joined.fill(1, a + 1, a + Math.max(1, decodeValueCount(b, 0)));
				break;
			case OpCode.LOADNIL:
				joined.fill(1, a + 1, a + Math.max(1, b));
				break;
			case OpCode.STORE_MEM_WORDS:
			case OpCode.STORE_MEM_WORDS_D:
				joined.fill(1, a + 1, a + Math.max(1, c));
				break;
		}
	}
	// An open input or result uses the current top; neither a slot's position
	// above that base nor the size of the populated tail can be changed.
	pinned.fill(1, openBase);

	const ends: IntervalEnds = {
		start: new Int32Array(maxStack).fill(instructions.length * 2),
		end: new Int32Array(maxStack).fill(-1),
		at: 0,
	};
	const liveAcrossCall = new Map<number, Set<number>>();
	computeInstructionLivenessAt(instructions, maxStack - 1, [], resolveClosure, 'in', (index, live) => {
		// The outgoing call window tail is a liveness kill rather than a set of actual writes.
		// Only fixed results write actual slots; open windows are pinned.
		const instruction = instructions[index];
		ends.at = index * 2 + 1;
		if (instruction.op === CallOperation.Call) {
			const length = decodeValueCount(instruction.c, 0);
			for (let offset = 0; offset < length; offset += 1) markInterval(ends, instruction.a + offset);
			const base = instruction.a;
			if (base < openBase && pinned[base] === 0) {
				let kept = liveAcrossCall.get(base);
				if (kept === undefined) {
					kept = new Set<number>();
					liveAcrossCall.set(base, kept);
				}
				for (let register = 0; register < base; register += 1)
					if (live[register] !== 0 || pinned[register] !== 0) kept.add(register);
			}
		} else {
			visitInstructionDefs(instruction, maxStack - 1, ends, markInterval);
		}
		ends.at = index * 2;
		for (let register = 0; register < openBase; register += 1) {
			if (live[register] !== 0 && pinned[register] === 0) markInterval(ends, register);
		}
	});

	const slots = new Int32Array(maxStack);
	const occupants: Array<number[] | undefined> = new Array(maxStack);
	const slotTypes = homeTypes === undefined ? undefined : new Uint16Array(maxStack);
	if (slotTypes) slotTypes.set(homeTypes!.subarray(0, numParams));
	let changed = false;
	let reservation = 1;
	for (let first = 0; first < maxStack;) {
		let end = first + 1;
		while (end < maxStack && joined[end]) ++end;
		let minimum = 0;
		for (let r = first; r < end; ++r) {
			if (pinned[r] || r < numParams) { minimum = first; break; }
			// The result kills the suffix starting at r. Anything still live
			// below it must stay below the relocated call, even if the result
			// is discarded. Earlier members of this run stay ordered by design.
			const kept = liveAcrossCall.get(r);
			if (kept) for (const live of kept) if (live < first)
				minimum = Math.max(minimum, slots[live] + 1 - (r - first));
		}
		let target = first;
		placement: for (let base = minimum; base < first; ++base) {
			for (let r = first; r < end; ++r) {
				const slot = base + r - first;
				if (pinned[slot]) continue placement;
				if (slotTypes) {
					const incoming = homeTypes![r], existing = slotTypes[slot];
					// Reusing a logical slot must not turn either scalar lifetime
					// into a pair. Different scalar types would otherwise pay a
					// tag write at every definition for no physical-word saving.
					if (incoming !== SsaValueType.Unreached && existing !== SsaValueType.Unreached
						&& incoming !== existing && (wordValueWidth(incoming) !== WordValueWidth.Pair
							|| wordValueWidth(existing) !== WordValueWidth.Pair)) continue placement;
				}
				const held = occupants[slot];
				if (held) for (const other of held)
					if (ends.start[r] <= ends.end[other] && ends.start[other] <= ends.end[r]) continue placement;
			}
			target = base;
			break;
		}
		for (let r = first; r < end; ++r) {
			const slot = slots[r] = target + r - first;
			if (slotTypes) slotTypes[slot] |= homeTypes![r];
			if (ends.end[r] >= 0) (occupants[slot] ??= []).push(r);
			if (ends.end[r] >= 0 || end - first > 1 || pinned[r] || r < numParams)
				reservation = Math.max(reservation, slot + 1);
		}
		changed ||= target !== first;
		first = end;
	}
	if (!changed) return undefined;

	const lane = (slot: number) => slots[slot];
	const allocated = instructions.map(instruction => placeInstructionRegisters(instruction, lane));
	return { slots, instructions: allocated, maxStack: reservation };
}

export function placeInstructionRegisters(instruction: Instruction, lane: (slot: number) => number): Instruction {
	if (instruction.op < 0) return { ...instruction, a: lane(instruction.a) };
	if (instruction.op === OpCode.MOV) {
		const mode = instruction.c;
		const hasA = mode !== ValueMoveKind.AddBase && mode !== ValueMoveKind.SetBase;
		const hasB = mode !== ValueMoveKind.ReadBase && mode !== ValueMoveKind.AddBase;
		return { ...instruction, a: hasA ? lane(instruction.a) : instruction.a, b: hasB ? lane(instruction.b) : instruction.b };
	}
	if (instruction.op === OpCode.JREG)
		return { ...instruction, a: lane(instruction.a), b: instruction.c === RegisterJumpMode.Link ? lane(instruction.b) : instruction.b };
	const reads = IR_REGISTER_READS[instruction.op];
	if (instruction.op === OpCode.JMP && instruction.a !== 0)
		return { ...instruction, a: lane(instruction.a - 1) + 1 };
	const a = (reads & REGISTER_OPERAND_A) !== 0 || IR_WRITES_A[instruction.op] !== 0
		|| instruction.op === OpCode.STORE_MEM_WORDS || instruction.op === OpCode.STORE_MEM_WORDS_D
		|| instruction.op === OpCode.JMP && instruction.a !== 0 || instruction.op === OpCode.LOADNIL ? lane(instruction.a) : instruction.a;
	const b = (reads & REGISTER_OPERAND_B) !== 0 && instruction.b >= 0 ? lane(instruction.b) : instruction.b;
	const c = (reads & REGISTER_OPERAND_C) !== 0 && instruction.c >= 0 ? lane(instruction.c) : instruction.c;
	return { ...instruction, a, b, c, rkMask: instruction.rkMask | IR_RK_OPERANDS[instruction.op] };
}
