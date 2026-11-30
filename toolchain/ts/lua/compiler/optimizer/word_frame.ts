import { tupleCallScratch, closedCallScratch, closedUncountedScratch, closedScalarScratch, hardwareCallScratch } from '../call_abi';
import { CallOperation, MemoryOperation, ReturnSource, decodeValueCount } from '../ir_opcode';
import type { Instruction } from './index';
import { visitInstructionOpenUpvalueRegisters, visitInstructionUses, type ClosureUpvalueResolver } from './liveness';
import { type inferSsaValueTypes, boundedReturnCount, replacesSupervisorContext, returnTypes, SsaValueType, WordValueWidth, wordValueWidth } from './value_types';
import { planWordTagWrites } from './word_tags';

function pinPair(home: Uint16Array, register: number): void {
	home[register] = SsaValueType.Any;
}

type LiveUseTypes = { home: Uint16Array; current: Int32Array; types: Uint16Array };

function joinUse(state: LiveUseTypes, register: number): void {
	const id = state.current[register];
	state.home[register] |= id < 0 ? SsaValueType.Any : state.types[id] || SsaValueType.Any;
}

export type WordLanes = { bases: Uint32Array; widths: Uint8Array; homeTypes: Uint16Array };
export type WordFrame = {
	/** Word offset and width of each logical register's stable home. */
	bases: Uint32Array;
	widths: Uint8Array;
	homeTypes: Uint16Array;
	wordCount: number;
	formalCount: number;
	/** Proven common result of all returning paths. */
	scalarResult?: SsaValueType;
	resultCount?: number;
	resultTypes?: Uint16Array;
	resultWire?: WordLanes;
	/** Per-instruction demand for a scalar definition's software tag. */
	tagWrites?: Uint8Array;
	scratch: typeof tupleCallScratch | typeof closedCallScratch | typeof closedUncountedScratch | typeof closedScalarScratch | typeof hardwareCallScratch;
};

/** Stable home layout for logical registers. Definitions sharing a Lua slot
 * must agree on their physical home, including across a phi or open cell.
 * The ABI prefix remains disjoint from the SSA homes. */
export function inferWordHomeTypes(
	rows: readonly Instruction[], analysis: ReturnType<typeof inferSsaValueTypes>, registerCount: number,
	formalCount: number, resolveClosure: ClosureUpvalueResolver, formalTypes?: Uint16Array,
): Uint16Array {
	const home = new Uint16Array(registerCount);
	if (formalTypes) home.set(formalTypes);
	else home.fill(SsaValueType.Any, 0, formalCount);
	const current = new Int32Array(registerCount);
	const state = { home, current, types: analysis.types };
	for (const row of rows) {
		visitInstructionOpenUpvalueRegisters(row, registerCount - 1, resolveClosure, home, pinPair);
		if ((row.op === CallOperation.Call && row.b === 0) || (row.op === CallOperation.Return && row.b === 0 && row.c === ReturnSource.Registers)) {
			const first = row.op === CallOperation.Call ? row.a + 1 : row.a;
			home.fill(SsaValueType.Any, first);
		}
		// A dynamic transfer writes a dense pair vector, even when an
		// individual result is never subsequently read.
		if (row.op === CallOperation.Varargs || row.op === CallOperation.Call
			&& !row.softwareCall && row.directResultTypes === undefined) {
			const count = decodeValueCount(row.op === CallOperation.Varargs ? row.b : row.c, registerCount - row.a);
			home.fill(SsaValueType.Any, row.a, row.a + count);
		}
	}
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
				if (def.reg < resultEnd && !replacesSupervisorContext(row)) joinUse(state, def.reg);
			}
		}
	}
	return home;
}

export function planWordFrame(
	rows: readonly Instruction[], analysis: ReturnType<typeof inferSsaValueTypes>, registerCount: number,
	formalCount: number, resolveClosure: ClosureUpvalueResolver, recordWords = 0, formalTypes?: Uint16Array, closed = false, hardware = false,
	optimizeTags = false,
): WordFrame {
	const home = inferWordHomeTypes(rows, analysis, registerCount, formalCount, resolveClosure, formalTypes);
	const resultCount = boundedReturnCount(rows, 'fixed');
	const bases = new Uint32Array(registerCount);
	const widths = new Uint8Array(registerCount);
	// A descriptor supplied at runtime can capture any binding by its
	// canonical pair offset, including the constant-pool owner passed
	// by load() to the RAM root closure. Its prefix is part of the ABI.
	let scratch: WordFrame['scratch'] = tupleCallScratch;
	if (closed && !rows.some(row => row.unknownFunctionBinding)) {
		if (hardware) scratch = hardwareCallScratch;
		else if (!rows.some(row => row.op === MemoryOperation.CopyPair || row.op === CallOperation.Call && !row.softwareCall))
			scratch = closedScalarScratch;
		else scratch = rows.some(row => row.op === CallOperation.ArgumentCount) ? closedCallScratch : closedUncountedScratch;
	}
	let wordCount: number = scratch.firstLocal;
	for (let slot = 0; slot < registerCount; ++slot) {
		if (slot === formalCount) wordCount += recordWords;
		bases[slot] = wordCount;
		const width = home[slot] === SsaValueType.Unreached ? WordValueWidth.NoWord : wordValueWidth(home[slot]);
		widths[slot] = width;
		wordCount += width;
	}
	if (registerCount === formalCount) wordCount += recordWords;
	const results = resultCount && (formalTypes || resultCount === 1) ? returnTypes(rows, analysis, resultCount) : undefined;
	const result = resultCount === 1 && results ? results[0] : SsaValueType.Unreached;
	let resultWire: WordLanes | undefined;
	if (results && results.length > 1 && results.some(type => wordValueWidth(type) !== WordValueWidth.Pair)) {
		const bases = new Uint32Array(results.length), widths = new Uint8Array(results.length);
		let offset: number = scratch.firstLocal;
		for (let i = 0; i < results.length; ++i) {
			bases[i] = offset;
			widths[i] = wordValueWidth(results[i]);
			offset += widths[i];
		}
		resultWire = { bases, widths, homeTypes: results };
	}
	const scalarResult = wordValueWidth(result) === WordValueWidth.Pair ? undefined : result;
	const frame: WordFrame = { bases, widths, homeTypes: home, formalCount, wordCount, scratch, scalarResult, resultCount, resultWire, resultTypes: results };
	if (optimizeTags) frame.tagWrites = planWordTagWrites(rows, frame, analysis, resolveClosure);
	return frame;
}
