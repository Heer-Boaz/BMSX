import { visitBranchTargets } from '../control_flow';
import { capturedCallHomes, createCallTargetProof } from '../window_call_targets';
import type { Proto } from '../program';
import type { ProgramCodeFunctionTarget } from '../program_object';
import type { Instruction } from './index';
import type { ClosureUpvalueResolver } from './liveness';
import { SsaValueType, type inferSsaValueTypes } from './value_types';

type InputFact = { inputs: Uint16Array; changed: boolean };
type InputEdge = InputFact & { caller: Entry; callee: Entry; pc: number };
type Entry = {
	proto: number; inputs: Uint16Array; arbitrary: boolean; callers: InputEdge[];
	sites: Map<number, InputEdge>; results: Map<number, Uint16Array>; result?: Uint16Array; queued: boolean;
	reachable: boolean; references: Entry[]; unprovedCallers: Entry[];
};
export type WordInputSite = ReadonlyMap<number, InputFact>;

/** A formal joins all its callers; each call result comes from its callee.
 * A value can alternate between these directions through any number of
 * calls. Settle the proofs before lowering mutates any of their producers. */
export function allocateCallInputs(protos: readonly Proto[], code: readonly { instructions: readonly Instruction[] }[],
	closed: ReadonlySet<number>, escaped: ReadonlySet<number>, rawEntries: ReadonlySet<number>,
	resolve: (symbol: ProgramCodeFunctionTarget) => number | undefined, captures: ClosureUpvalueResolver,
	analyze: (index: number, inputs: Uint16Array, sites: WordInputSite, results: ReadonlyMap<number, Uint16Array>, needsResult: boolean) => Uint16Array | undefined,
	allocate: (index: number, inputs: Uint16Array, results: ReadonlyMap<number, Uint16Array>) => void): void {
	const entries: Entry[] = protos.map((proto, index) => ({
		proto: index, inputs: new Uint16Array(proto.numParams).fill(rawEntries.has(index) ? SsaValueType.Integer : SsaValueType.Any),
		arbitrary: false, callers: [], sites: new Map(), results: new Map(), queued: false,
		reachable: false, references: [], unprovedCallers: [],
	}));
	for (const caller of entries) {
		const rows = code[caller.proto].instructions;
		let proof: ReturnType<typeof createCallTargetProof> | undefined;
		for (let i = 0; i < rows.length; ++i) {
			const row = rows[i];
			if (row.boundFunctionProto !== undefined) caller.references.push(entries[row.boundFunctionProto]);
			if (row.softwareCall !== undefined) {
				const target = resolve(row.softwareCall);
				if (target !== undefined) caller.references.push(entries[target]);
			}
			const symbol = rows[i].symbolicReloc;
			if (!symbol) continue;
			const target = resolve(symbol);
			if (target === undefined) continue;
			caller.references.push(entries[target]);
			if (!closed.has(target) || escaped.has(target) || rawEntries.has(target)) continue;
			if (!proof) {
				const branches = new Set<number>();
				for (const row of rows) visitBranchTargets(row, pc => branches.add(pc));
				proof = createCallTargetProof(rows, protos[caller.proto].maxStack, branches, captures, capturedCallHomes(rows, protos[caller.proto].maxStack, captures));
			}
			const callee = entries[target], pc = proof.direct(i);
			if (pc < 0 || rows[pc].b === 0) { callee.unprovedCallers.push(caller); continue; }
			const edge = { caller, callee, pc, changed: false, inputs: new Uint16Array(callee.inputs.length).fill(SsaValueType.Any) };
			caller.sites.set(pc, edge);
			callee.callers.push(edge);
		}
	}
	// Inlining can leave a closed prototype with no executable reference.
	// Its unknown formals are not callers of the live program. Follow every
	// function reference from actual entries, including closures and raw
	// firmware edges, before joining the private call signatures.
	const reachable = entries.filter(entry => !closed.has(entry.proto) || escaped.has(entry.proto) || rawEntries.has(entry.proto));
	for (const entry of reachable) entry.reachable = true;
	for (let cursor = 0; cursor < reachable.length; ++cursor) {
		for (const target of reachable[cursor].references) {
			if (target.reachable) continue;
			target.reachable = true;
			reachable.push(target);
		}
	}
	for (const entry of entries) {
		entry.callers = entry.callers.filter(edge => edge.caller.reachable);
		entry.arbitrary = entry.unprovedCallers.some(caller => caller.reachable);
	}
	const pending: Entry[] = [];
	function enqueue(entry: Entry): void {
		if (!entry.queued) { entry.queued = true; pending.push(entry); }
	}
	for (const entry of reachable) if (entry.callers.length || entry.sites.size) enqueue(entry);
	while (pending.length) {
		const entry = pending.pop()!;
		entry.queued = false;
		if (!entry.arbitrary && entry.callers.length) {
			for (let n = 0; n < entry.inputs.length; ++n) {
				let joined = 0;
				for (const edge of entry.callers) joined |= edge.inputs[n];
				entry.inputs[n] = joined;
			}
		}
		const result = analyze(entry.proto, entry.inputs, entry.sites, entry.results, entry.callers.length !== 0);
		if (result && (!entry.result || result.some((type, i) => (type & entry.result![i]) !== entry.result![i]))) {
			if (!entry.result) entry.result = result;
			else for (let i = 0; i < result.length; ++i) entry.result[i] &= result[i];
			for (const edge of entry.callers) {
				edge.caller.results.set(edge.pc, entry.result);
				enqueue(edge.caller);
			}
		}
		for (const edge of entry.sites.values()) if (edge.changed) {
			edge.changed = false;
			if (!edge.callee.arbitrary) enqueue(edge.callee);
		}
	}
	for (const entry of entries) allocate(entry.proto, entry.inputs, entry.results);
}

/** Join the reaching SSA definitions before the call kills its suffix. */
export function collectCallInputs(rows: readonly Instruction[], analysis: ReturnType<typeof inferSsaValueTypes>,
	captured: ReadonlySet<number>, sites: WordInputSite): void {
	const current: number[] = [];
	for (let b = 0; b < analysis.blocks.length; ++b) {
		const entry = analysis.entryValuesByBlock[b];
		if (!entry) continue;
		for (let r = 0; r < entry.length; ++r) current[r] = entry[r];
		const { start, end } = analysis.blocks[b];
		for (let i = start; i < end; ++i) {
			const site = sites.get(i);
			if (site) {
				const { a, b: count } = rows[i];
				for (let n = 0; n < site.inputs.length; ++n) {
					const reg = a + n + 1, id = current[reg];
					const type = n >= count - 1 ? SsaValueType.Nil : captured.has(reg) || id === undefined || id < 0
						? SsaValueType.Any : analysis.useType(i, id) || SsaValueType.Any;
					const refined = site.inputs[n] & type;
					if (refined !== site.inputs[n]) { site.inputs[n] = refined; site.changed = true; }
				}
			}
			for (const def of analysis.instrDefs[i]) current[def.reg] = def.valueId;
		}
	}
}
