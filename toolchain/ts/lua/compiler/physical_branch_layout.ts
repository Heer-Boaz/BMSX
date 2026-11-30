import type { ProgramStackMap } from './program';
import { INSTRUCTION_BYTES, BASE_BX_BITS, MAX_SIGNED_BX, MIN_SIGNED_BX } from '../../../../machine/ts/spec/blua32/instruction_format';
import type { Instruction } from './optimizer';

export type BranchLayoutBody = {
	instructions: readonly Instruction[];
	wordWidths: Uint8Array;
	starts: Uint32Array;
};

const SHORT_LIMIT = 1 << (BASE_BX_BITS - 1);

export function layoutPhysicalBranches(bodies: readonly BranchLayoutBody[]): void {
	const bodyStarts = new Uint32Array(bodies.length);
	let changed: boolean;
	do {
		let pc = 0;
		for (let i = 0; i < bodies.length; ++i) {
			const { wordWidths, starts } = bodies[i];
			bodyStarts[i] = pc;
			let word = 0;
			for (let index = 0; index < wordWidths.length; ++index) {
				starts[index] = word;
				word += wordWidths[index];
			}
			starts[wordWidths.length] = word;
			pc += word;
		}
		changed = false;
		for (let i = 0; i < bodies.length; ++i) {
			const { instructions, wordWidths, starts } = bodies[i];
			for (let index = 0; index < instructions.length; ++index) {
				const row = instructions[index];
				if (row.format !== 'AsBx') continue;
				const target = row.jumpProtoIndex;
				if (target === undefined && row.target === null) throw new Error('Unpatched BLua32 branch.');
				const displacement = target === undefined
					? starts[row.target!] - starts[index + 1]
					: bodyStarts[target] - bodyStarts[i] - starts[index + 1];
				if (displacement < MIN_SIGNED_BX || displacement > MAX_SIGNED_BX)
					throw new Error(`BLua32 branch out of range: ${displacement}.`);
				// Growing any instruction can only increase a branch's span.
				if (wordWidths[index] === 1 && (displacement < -SHORT_LIMIT || displacement >= SHORT_LIMIT)) {
					wordWidths[index] = 2;
					changed = true;
				}
			}
		}
	} while (changed);
}

export type StackMapContinuation = Omit<ProgramStackMap, 'pcOffset'> & { instruction: number };

/** Resolve after branch widening; a link addresses the next complete instruction. */
export function resolveStackMapContinuations(
	starts: Uint32Array, continuations: readonly StackMapContinuation[],
): ProgramStackMap[] {
	return continuations.map(({ instruction, ...map }) => ({ pcOffset: starts[instruction] * INSTRUCTION_BYTES, ...map }));
}
