import { INSTRUCTION_BYTES } from '../../spec/blua32/instruction_format';
import { OpCode } from '../../spec/blua32/opcode';
import { compiledArithmeticSupports } from './compiled_block_arithmetic';
import { COMPILED_BLOCK_MAX_INSTRUCTIONS, type CompiledBlockSource } from './compiled_block';
import { fixedRegisterWrites } from './compiled_register_plan';

type LoopImports = {
	first: number; last: number; body: number;
	readonly homes: Map<number, number>;
};

// A static JS region has no recorded path through an arbitrary conditional.
// Peel a straight, read-only path back to a known head. The real first lap
// defines each import at its issuing instruction; no user operation is
// speculated. The copy is private and can never be entered by dispatch.
export function planLoopImports(plans: readonly CompiledBlockSource[], successors: readonly Set<number>[],
	defs: readonly Set<number>[], lastWords: readonly number[]) {
	const imports = new Map<number, LoopImports>(), copies: number[] = [];
	let maxHomes = 0, claimed = -1;
	let crossEntries: Set<number> | undefined;
	for (let last = 0; last < plans.length; ++last) {
		const {page, pc} = plans[last], word = lastWords[last], branch = page.ops[word];
		if (branch !== OpCode.FORLOOP && branch !== OpCode.JMP && branch !== OpCode.JMPIF && branch !== OpCode.JMPIFNOT) continue;
		const target = page.bx[word];
		if (target > pc) continue;
		for (const first of successors[last]) {
			if (plans[first].pc !== target || first <= claimed || first > last) continue;
			// A public entry in the middle starts unprimed. An internal
			// jump into the middle could instead carry another lap's imports.
			let linear = true;
			if (first < last) {
				if (!crossEntries) {
					crossEntries = new Set<number>();
					for (let i = 0; i < successors.length; ++i) for (const to of successors[i])
						if (to !== i + 1) crossEntries.add(to);
				}
				for (let i = first; i < last; ++i)
					if (!plans[i].fallthrough || crossEntries.has(i + 1)) { linear = false; break; }
				if (!linear) continue;
			}
			const written = new Set<number>();
			for (let i = first; i <= last; ++i) for (const slot of defs[i]) written.add(slot);
			const stable = new Set<number>(), homes = new Map<number, number>(), captures = new Map<number, number>();
			let count = 0, rows = 0;
			for (let i = first; linear && i <= last; ++i) {
				const plan = plans[i], p = plan.page;
				for (let w = plan.firstWord; w < plan.endWord; w += p.widths[w]) {
					const op = p.ops[w], a = p.a[w], b = p.b[w];
					if (++rows > COMPILED_BLOCK_MAX_INSTRUCTIONS || !(compiledArithmeticSupports(op)
						|| op === OpCode.GETUP || op === OpCode.GETFIELD || op === OpCode.GETI || op === OpCode.GETT
						|| op === OpCode.MOV || op === OpCode.LOADK || op === OpCode.LOADNIL || op === OpCode.KBOOL
						|| op === OpCode.K0 || op === OpCode.K1 || op === OpCode.KSMI || op === OpCode.NOT || op === OpCode.LEN
						|| (w === word && i === last && (op !== OpCode.JMP || a === 0)))) { linear = false; break; }
					const input = !written.has(b) || stable.has(b);
					const writes = fixedRegisterWrites(op, b);
					if (writes === 1) stable.delete(a);
					else if (writes > 1) for (const slot of stable) if (slot >= a && slot < a + writes) stable.delete(slot);
					const at = plan.pc + (w - plan.firstWord) * INSTRUCTION_BYTES;
					if (op === OpCode.GETUP) {
						let home = captures.get(b);
						if (home === undefined) { home = count++; captures.set(b, home); }
						homes.set(at, home); stable.add(a);
					} else if (op === OpCode.GETFIELD && input) {
						homes.set(at, count++); stable.add(a);
					} else if (op === OpCode.MOV && input) stable.add(a);
				}
			}
			if (!linear || !homes.size) continue;
			const loop = { first, last, body: plans.length + copies.length, homes };
			for (let i = first; i <= last; ++i) { copies.push(i); imports.set(i, loop); }
			maxHomes = Math.max(maxHomes, count); claimed = last;
		}
	}
	return {imports, copies, maxHomes};
}
