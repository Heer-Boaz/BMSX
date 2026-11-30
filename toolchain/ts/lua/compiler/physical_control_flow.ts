import { OpCode, opcodeCanSkip } from '../../../../machine/ts/spec/blua32/opcode';
import type { Instruction } from './optimizer';
import type { WindowBodyLowering } from './window_calls';

export type PhysicalSkipGuard = { first: number; end: number };

function localJump(row: Instruction): boolean {
	return row.op === OpCode.JMP && row.a === 0 && row.jumpProtoIndex === undefined && row.target !== null;
}

function hasBoundary(row: Instruction): boolean {
	return row.statementRange !== undefined || row.resumeRange !== undefined || row.resumeId !== undefined;
}

/** Finalize the control flow once each logical operation has an actual word
 * sequence. A one-instruction replacement needs no skip trampoline. Keep
 * every physical continuation and source boundary on the same instruction
 * while threading the remaining, side-effect-free local jumps. */
export function simplifyPhysicalControlFlow(body: WindowBodyLowering, guards: readonly PhysicalSkipGuard[]): WindowBodyLowering {
	const rows = body.instructions, count = rows.length;
	const keep = new Uint8Array(count).fill(1);
	for (const { first, end } of guards) {
		if (end === first + 3) {
			keep[first] = keep[first + 1] = 0;
			const source = rows[first], target = rows[first + 2];
			target.statementRange = source.statementRange;
			target.resumeRange = source.resumeRange;
			target.resumeId = source.resumeId;
		} else if (end === first + 2) {
			// Both outcomes of a skip over an empty operation continue at
			// the next operation. Its one-word jump remains the skip victim.
			keep[first + 1] = 0;
		}
	}
	const next = new Uint32Array(count + 1);
	next[count] = count;
	for (let i = count; i-- > 0;) next[i] = keep[i] ? i : next[i + 1];
	const resolved = new Int32Array(count + 1).fill(-1), visiting = new Uint32Array(count);
	resolved[count] = count;
	let generation = 0;
	const path: number[] = [];
	const resolve = (target: number): number => {
		path.length = 0;
		++generation;
		let current = next[target];
		while (current < count && localJump(rows[current]) && !hasBoundary(rows[current])) {
			if (resolved[current] !== -1) { current = resolved[current]; break; }
			if (visiting[current] === generation) break;
			visiting[current] = generation;
			path.push(current);
			current = next[rows[current].target!];
		}
		for (const index of path) resolved[index] = current;
		return current;
	};
	for (let i = 0; i < count; ++i) if (keep[i] && localJump(rows[i])) rows[i].target = resolve(rows[i].target!);
	// Removing a hardware skip's victim would change its destination. Those
	// rows remain, even when the victim happens to be a jump to its successor.
	const skipped = new Uint8Array(count);
	for (let i = 0; i < count; ++i) if (keep[i] && opcodeCanSkip(rows[i].op as OpCode)) skipped[next[i + 1]] = 1;
	let following = count;
	for (let i = count; i-- > 0;) {
		if (!keep[i]) continue;
		const row = rows[i];
		if (!skipped[i] && !hasBoundary(row) && localJump(row) && row.target === following) keep[i] = 0;
		else following = i;
	}
	const mapped = new Uint32Array(count + 1);
	let length = 0;
	for (let i = 0; i < count; ++i) { mapped[i] = length; length += keep[i]; }
	mapped[count] = length;
	for (let i = count; i-- > 0;) if (!keep[i]) mapped[i] = mapped[i + 1];
	const instructions: Instruction[] = [], origins: number[] = [];
	for (let i = 0; i < count; ++i) {
		if (!keep[i]) continue;
		const row = rows[i];
		if ((row.op === OpCode.JMP || row.op === OpCode.JAL) && row.jumpProtoIndex === undefined && row.target !== null)
			row.target = mapped[row.target];
		else if (row.op === OpCode.JREG && row.branchTargets !== undefined)
			row.branchTargets = row.branchTargets.map(target => mapped[target]);
		instructions.push(row); origins.push(body.origins[i]);
	}
	return { ...body, instructions, origins, starts: body.starts.map(start => mapped[start]),
		stackMapContinuations: body.stackMapContinuations?.map(row => ({ ...row, instruction: mapped[row.instruction] })),
		softwareCalls: body.softwareCalls.map(row => ({ ...row, start: mapped[row.start], jump: mapped[row.jump], end: mapped[row.end] })),
		linkSlots: body.linkSlots.map(row => ({ ...row, instruction: mapped[row.instruction] })),
	};
}
