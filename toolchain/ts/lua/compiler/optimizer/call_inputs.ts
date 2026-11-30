import { stronglyConnectedComponents, type StronglyConnectedNode } from '../../../collections/strongly_connected_components';
import { visitBranchTargets } from '../control_flow';
import { capturedCallHomes, createCallTargetProof } from '../window_call_targets';
import type { Proto } from '../program';
import type { ProgramCodeFunctionTarget } from '../program_object';
import type { Instruction } from './index';
import type { ClosureUpvalueResolver } from './liveness';
import { SsaValueType, type inferSsaValueTypes } from './value_types';

type Entry = StronglyConnectedNode<Entry> & {
	proto: number; inputs: Uint16Array; dependencies: Entry[]; sites: Map<number, Entry>; results: Map<number, Uint16Array>; result?: Uint16Array;
};
export type WordInputSite = ReadonlyMap<number, { inputs: Uint16Array }>;

/** Visit callers before their callees. A code address observed anywhere
 * other than a proved call admits arbitrary incoming Lua values. */
export function allocateCallInputs(protos: readonly Proto[], code: readonly { instructions: readonly Instruction[] }[],
	closed: ReadonlySet<number>, escaped: ReadonlySet<number>, rawEntries: ReadonlySet<number>,
	resolve: (symbol: ProgramCodeFunctionTarget) => number | undefined, captures: ClosureUpvalueResolver,
	inferReturn: (index: number, results: ReadonlyMap<number, Uint16Array>) => Uint16Array | undefined,
	inferInputs: (index: number, inputs: Uint16Array, outgoing: WordInputSite, results: ReadonlyMap<number, Uint16Array>) => void,
	allocate: (index: number, inputs: Uint16Array, results: ReadonlyMap<number, Uint16Array>, resultCount: number | undefined) => Uint16Array | undefined): void {
	const entries: Entry[] = protos.map((proto, index) => ({
		proto: index, inputs: new Uint16Array(proto.numParams), dependencies: [], sites: new Map(), results: new Map(),
		index: -1, lowlink: 0, component: -1, active: false,
	}));
	for (const caller of entries) {
		const rows = code[caller.proto].instructions;
		let branches: Set<number> | undefined;
		let proof: ReturnType<typeof createCallTargetProof>;
		for (let i = 0; i < rows.length; ++i) {
			const symbol = rows[i].symbolicReloc;
			if (!symbol) continue;
			const target = resolve(symbol);
			if (target === undefined || !closed.has(target) || escaped.has(target) || rawEntries.has(target)) continue;
			if (!branches) {
				branches = new Set();
				const captured = capturedCallHomes(rows, protos[caller.proto].maxStack, captures);
				for (const row of rows) visitBranchTargets(row, pc => branches!.add(pc));
				proof = createCallTargetProof(rows, protos[caller.proto].maxStack, branches, captures, captured);
			}
			const entry = entries[target];
			const at = proof!.direct(i);
			if (at < 0 || rows[at].b === 0) { entry.inputs.fill(SsaValueType.Any); continue; }
			caller.sites.set(at, entry);
			entry.dependencies.push(caller);
		}
	}
	const components = stronglyConnectedComponents(entries);
	// Prove results with arbitrary formals before using them to classify
	// arguments. No caller assumptions or speculative recursive results.
	for (let i = components.length - 1; i >= 0; --i) for (const entry of components[i]) {
		for (const [pc, callee] of entry.sites)
			if (callee.component !== entry.component && callee.result !== undefined) entry.results.set(pc, callee.result);
		if (entry.dependencies.length) entry.result = inferReturn(entry.proto, entry.results);
	}
	for (const component of components) {
		for (const entry of component) {
			if (rawEntries.has(entry.proto)) entry.inputs.fill(SsaValueType.Integer);
			else if (!entry.dependencies.length || component.length > 1 || entry.dependencies.includes(entry))
				entry.inputs.fill(SsaValueType.Any);
		}
		for (const entry of component) if (entry.sites.size) inferInputs(entry.proto, entry.inputs, entry.sites, entry.results);
	}
	// The caller-to-callee pass proved the formal masks without assuming
	// these refined results. Propagate them back to callers before lowering
	// mutates logical instructions or fixes the production wire widths.
	for (let i = components.length - 1; i >= 0; --i) for (const entry of components[i]) {
		for (const [pc, callee] of entry.sites)
			if (callee.component !== entry.component && callee.result !== undefined) entry.results.set(pc, callee.result);
		entry.result = allocate(entry.proto, entry.inputs, entry.results, entry.result?.length);
	}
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
					site.inputs[n] |= n >= count - 1 ? SsaValueType.Nil : captured.has(reg) || id === undefined || id < 0
						? SsaValueType.Any : analysis.useType(i, id) || SsaValueType.Any;
				}
			}
			for (const def of analysis.instrDefs[i]) current[def.reg] = def.valueId;
		}
	}
}
