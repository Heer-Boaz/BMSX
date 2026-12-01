import { CallOperation } from './ir_opcode';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { getJumpTarget, isJump, isSkipInstruction } from './control_flow';
import type { Instruction } from './optimizer';
import { visitInstructionDefs, visitInstructionUses, type ClosureCaptureResolver } from './optimizer/liveness';

type Match = { register: number; found: boolean };
type WindowCallTargetProof = {
	instruction: number;
	loads: readonly number[];
	// Instruction entries reached with a defined PC that can still
	// arrive at this call without an intervening write to its register.
	live: readonly number[];
};
function matchRegister(match: Match, register: number): void {
	if (match.register === register) match.found = true;
}

/** A relocated function may become a raw PC only if no path reads it as a
 * Value and every possible definition at its sole call site can become raw. */
function createWindowCallTargetProof(
	instructions: readonly Instruction[], maxStack: number, resolveClosure: ClosureCaptureResolver,
): (load: number) => WindowCallTargetProof | undefined {
	if (instructions.some(row => row.op === OpCode.JAL || row.op === OpCode.JREG)) return () => undefined;
	const count = instructions.length;
	const successors: number[][] = Array.from({ length: count }, () => []);
	const predecessors: number[][] = Array.from({ length: count }, () => []);
	for (let pc = 0; pc < count; ++pc) {
		const row = instructions[pc], next = pc + 1;
		const outgoing = successors[pc];
		switch (row.op) {
			case CallOperation.Return: case OpCode.RFE:
				break;
			case OpCode.JMP:
				outgoing.push(getJumpTarget(row));
				break;
			default:
				outgoing.push(next);
				if (isSkipInstruction(row)) outgoing.push(next + 1);
				break;
		}
		for (const target of outgoing) if (target < count) predecessors[target].push(pc);
	}

	const match: Match = { register: 0, found: false };
	function overwrites(row: Instruction): boolean {
		if (row.op === CallOperation.Call && row.a <= match.register) return true;
		match.found = false;
		visitInstructionDefs(row, maxStack - 1, match, matchRegister);
		return match.found;
	}
	function opaque(row: Instruction): boolean {
		return row.op === OpCode.HALT || row.op === OpCode.RFE || row.op === OpCode.SVC || (row.op === OpCode.JMP && row.a !== 0);
	}

	const consumers = new Map<number, number>();
	function findConsumer(load: number): number {
		const previous = consumers.get(load);
		if (previous !== undefined) return previous;
		match.register = instructions[load].a;
		const pending = successors[load].slice(), visited = new Set<number>();
		let consumer = -1;
		while (pending.length !== 0) {
			const pc = pending.pop()!;
			if (pc >= count || visited.has(pc)) continue;
			visited.add(pc);
			const row = instructions[pc];
			if (row.op === CallOperation.Call && row.a === match.register) {
				if ((consumer !== -1 && consumer !== pc) || (pc > 0 && isSkipInstruction(instructions[pc - 1]))) {
					consumer = -1;
					break;
				}
				consumer = pc;
			} else {
				match.found = false;
				visitInstructionUses(row, maxStack - 1, resolveClosure, match, matchRegister);
				if (match.found || opaque(row)) {
					consumer = -1;
					break;
				}
				if (!overwrites(row)) for (const target of successors[pc]) pending.push(target);
			}
		}
		consumers.set(load, consumer);
		return consumer;
	}

	const definitions = new Map<number, WindowCallTargetProof>();
	return (load: number) => {
		const instruction = findConsumer(load);
		if (instruction <= 0) return; // The entry itself also has the incoming frame as a predecessor.
		let proof = definitions.get(instruction);
		if (proof === undefined) {
			match.register = instructions[instruction].a;
			const pending = predecessors[instruction].slice(), visited = new Set<number>();
			const found: number[] = [], live: number[] = [instruction];
			while (pending.length !== 0) {
				const pc = pending.pop()!;
				if (visited.has(pc)) continue;
				visited.add(pc);
				const row = instructions[pc];
				if (overwrites(row)) {
					if (row.op !== OpCode.LOADK || row.symbolicReloc === undefined || findConsumer(pc) !== instruction) {
						found.length = 0;
						break;
					}
					found.push(pc);
				} else if (pc === 0 || opaque(row)) {
					found.length = 0;
					break;
				} else {
					live.push(pc);
					for (const predecessor of predecessors[pc]) pending.push(predecessor);
				}
			}
			proof = { instruction, loads: found, live: live.sort((a, b) => a - b) };
			definitions.set(instruction, proof);
		}
		if (proof.loads.includes(load)) return proof;
	};
}

function markRegister(registers: Set<number>, register: number): void {
	registers.add(register);
}

/** Prove the materialized Function value is consumed only by the direct call. */
function straightLineCall(instructions: readonly Instruction[], maxStack: number, start: number,
	entries: ReadonlySet<number>, resolveClosure: ClosureCaptureResolver): number {
	if (start > 0 && isSkipInstruction(instructions[start - 1])) return -1;
	const register = instructions[start].a;
	const registers = new Set<number>();
	for (let i = start + 1; i < instructions.length; ++i) {
		const instruction = instructions[i];
		if (entries.has(i) || isSkipInstruction(instructions[i - 1])) return -1;
		if (instruction.op === CallOperation.Call && instruction.a === register) return i;
		if (isJump(instruction) || instruction.op === OpCode.SVC || instruction.op === OpCode.JREG || instruction.op === CallOperation.Return
			|| instruction.op === OpCode.HALT || instruction.op === OpCode.RFE) return -1;
		registers.clear();
		visitInstructionUses(instruction, maxStack - 1, resolveClosure, registers, markRegister);
		visitInstructionDefs(instruction, maxStack - 1, registers, markRegister);
		// A call truncates the suffix even when it discards all results.
		if (registers.has(register) || (instruction.op === CallOperation.Call && instruction.a <= register)) return -1;
	}
	return -1;
}

/** Arguments may branch after loading the callable. The direct wire is
 * private if every reaching path still names that one relocation. Reuse
 * the CFG walk for finite dispatch sets and for subsequent loads. */
export function createCallTargetProof(rows: readonly Instruction[], maxStack: number, entries: ReadonlySet<number>,
	resolve: ClosureCaptureResolver) {
	let walk: ReturnType<typeof createWindowCallTargetProof> | undefined;
	const joined = (load: number) => {
		walk ??= createWindowCallTargetProof(rows, maxStack, resolve);
		return walk(load);
	};
	return {
		joined,
		direct(load: number): number {
			const pc = straightLineCall(rows, maxStack, load, entries, resolve);
			if (pc >= 0) return pc;
			const choice = joined(load);
			return choice?.loads.length === 1 ? choice.instruction : -1;
		},
	};
}
