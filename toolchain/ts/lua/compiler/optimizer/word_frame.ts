import { WordCallRegister } from '../call_abi';
import { CallOperation, decodeValueCount } from '../ir_opcode';
import type { Instruction } from './index';
import { visitInstructionOpenUpvalueRegisters, visitInstructionUses, type ClosureUpvalueResolver } from './liveness';
import { type inferSsaValueTypes, SsaValueType, WordValueWidth, wordValueWidth } from './value_types';

function pinPair(home: Uint16Array, register: number): void {
	home[register] = SsaValueType.Any;
}

type LiveUseTypes = { home: Uint16Array; current: Int32Array; types: Uint16Array };

function joinUse(state: LiveUseTypes, register: number): void {
	const id = state.current[register];
	state.home[register] |= id < 0 ? SsaValueType.Any : state.types[id] || SsaValueType.Any;
}

export type WordFrame = {
	/** Word offset and width of each logical register's stable home. */
	bases: Uint32Array;
	widths: Uint8Array;
	homeTypes: Uint16Array;
	wordCount: number;
};

/** Stable home layout for logical registers. Definitions sharing a Lua slot
 * must agree on their physical home, including across a phi or open cell.
 * The ABI prefix remains disjoint from the SSA homes. */
export function planWordFrame(
	rows: readonly Instruction[], analysis: ReturnType<typeof inferSsaValueTypes>, registerCount: number,
	incomingPairCount: number, resolveClosure: ClosureUpvalueResolver,
): WordFrame {
	const home = new Uint16Array(registerCount);
	home.fill(SsaValueType.Any, 0, incomingPairCount);
	const current = new Int32Array(registerCount);
	const state = { home, current, types: analysis.types };
	for (const row of rows)
		visitInstructionOpenUpvalueRegisters(row, registerCount - 1, resolveClosure, home, pinPair);
	for (let blockIndex = 0; blockIndex < analysis.blocks.length; ++blockIndex) {
		const entry = analysis.entryValuesByBlock[blockIndex];
		if (!entry) continue; // Unreachable blocks have no SSA uses or definitions.
		current.fill(-1);
		current.set(entry);
		const { start, end } = analysis.blocks[blockIndex];
		for (let i = start; i < end; ++i) {
			const row = rows[i];
			visitInstructionUses(row, registerCount - 1, resolveClosure, state, joinUse);
			// CALL kills its full suffix in SSA, but it only defines the
			// requested results. Do not widen dead homes for scratch kills.
			const resultEnd = row.op === CallOperation.Call
				? row.a + decodeValueCount(row.c, registerCount - row.a) : registerCount;
			for (const def of analysis.instrDefs[i]) {
				current[def.reg] = def.valueId;
				if (def.reg < resultEnd) joinUse(state, def.reg);
			}
		}
	}
	const bases = new Uint32Array(registerCount);
	const widths = new Uint8Array(registerCount);
	let wordCount: number = WordCallRegister.FirstLocal;
	for (let slot = 0; slot < registerCount; ++slot) {
		bases[slot] = wordCount;
		const width = home[slot] === SsaValueType.Unreached ? WordValueWidth.NoWord : wordValueWidth(home[slot]);
		widths[slot] = width;
		wordCount += width;
	}
	return { bases, widths, homeTypes: home, wordCount };
}
