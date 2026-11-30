import type { buildRegisterSsa } from './ssa';
import { stronglyConnectedComponents, type StronglyConnectedNode } from '../../../collections/strongly_connected_components';
import { IndexWorklist } from '../../../collections/index_worklist';

type ControlGraph = ReturnType<typeof buildRegisterSsa>;

export type EffectDefinition = { pc: number; cell: number; inputs: readonly number[] };
export type EffectUse = { pc: number; cells: readonly number[] };
export type EffectNode = {
	cell: number;
	/** -1 is the initial value; -2 is a phi; otherwise a definition ordinal. */
	definition: number;
	inputs: number[];
};

/** Dominance intervals also distinguish an allocation in a loop body from
 * the previous iteration's value arriving at the loop header. */
export function dominatorIntervals(graph: ControlGraph) {
	const enter = new Uint32Array(graph.blocks.length), leave = new Uint32Array(graph.blocks.length);
	const pending = [0];
	let clock = 0;
	while (pending.length !== 0) {
		const item = pending.pop()!;
		if (item < 0) { leave[~item] = clock; continue; }
		enter[item] = ++clock;
		pending.push(~item);
		const children = graph.domChildren[item];
		for (let i = children.length - 1; i >= 0; --i) pending.push(children[i]);
	}
	return { enter, leave };
}

/** Promote explicit effect cells to SSA. There is one mutable reaching
 * vector during renaming, no block-by-cell entry snapshots. Joins exist
 * only on iterated dominance frontiers of actual writes. Consumers prune
 * dead phi chains by asking for the dependency graph of their real uses. */
export function buildSparseEffectSsa(graph: ControlGraph, cellCount: number,
	definitions: readonly EffectDefinition[], uses: readonly EffectUse[]) {
	const nodes: EffectNode[] = Array.from({ length: cellCount }, (_, cell) => ({ cell, definition: -1, inputs: [] }));
	const definitionNodes = new Int32Array(definitions.length).fill(-1);
	const useValues: number[][] = uses.map(() => []);
	const definitionsAt = new Map<number, number[]>(), usesAt = new Map<number, number[]>();
	const defBlocks = new Map<number, Set<number>>();
	for (let d = 0; d < definitions.length; ++d) {
		const definition = definitions[d], block = graph.blockForIndex[definition.pc];
		if (!graph.reachable[block]) continue;
		let at = definitionsAt.get(definition.pc);
		if (at === undefined) definitionsAt.set(definition.pc, at = []);
		at.push(d);
		let blocks = defBlocks.get(definition.cell);
		if (blocks === undefined) defBlocks.set(definition.cell, blocks = new Set());
		blocks.add(block);
		definitionNodes[d] = nodes.length;
		nodes.push({ cell: definition.cell, definition: d, inputs: [] });
	}
	for (let u = 0; u < uses.length; ++u) {
		const use = uses[u];
		if (!graph.reachable[graph.blockForIndex[use.pc]]) continue;
		let at = usesAt.get(use.pc);
		if (at === undefined) usesAt.set(use.pc, at = []);
		at.push(u);
	}
	const parent = new Int32Array(graph.blocks.length).fill(-1);
	for (let block = 0; block < graph.domChildren.length; ++block)
		for (const child of graph.domChildren[block]) parent[child] = block;
	const frontiers = new Map<number, Set<number>>();
	for (let block = 0; block < graph.blocks.length; ++block) {
		if (!graph.reachable[block]) continue;
		const predecessors = graph.predecessors[block].filter(pred => graph.reachable[pred] !== 0);
		if (predecessors.length < 2) continue;
		for (const pred of predecessors) {
			let runner = pred;
			while (runner !== parent[block] && runner >= 0) {
				let frontier = frontiers.get(runner);
				if (frontier === undefined) frontiers.set(runner, frontier = new Set());
				frontier.add(block);
				runner = parent[runner];
			}
		}
	}
	const phis = new Map<number, Map<number, number>>();
	for (const [cell, blocks] of defBlocks) {
		const pending = [...blocks], placed = new Set<number>();
		while (pending.length !== 0) {
			const frontier = frontiers.get(pending.pop()!);
			if (frontier === undefined) continue;
			for (const block of frontier) {
				if (placed.has(block)) continue;
				placed.add(block);
				let at = phis.get(block);
				if (at === undefined) phis.set(block, at = new Map());
				at.set(cell, nodes.length);
				nodes.push({ cell, definition: -2, inputs: new Array(graph.predecessors[block].length).fill(-1) });
				if (!blocks.has(block)) pending.push(block);
			}
		}
	}
	const current = Int32Array.from({ length: cellCount }, (_, i) => i);
	const undoCells: number[] = [], undoValues: number[] = [], checkpoints: number[] = [];
	const write = (cell: number, value: number): void => {
		undoCells.push(cell); undoValues.push(current[cell]); current[cell] = value;
	};
	const pending = [0];
	while (pending.length !== 0) {
		const item = pending.pop()!;
		if (item < 0) {
			const checkpoint = checkpoints.pop()!;
			while (undoCells.length > checkpoint) current[undoCells.pop()!] = undoValues.pop()!;
			continue;
		}
		checkpoints.push(undoCells.length);
		const block = item, at = phis.get(block);
		if (at !== undefined) for (const [cell, value] of at) write(cell, value);
		for (let pc = graph.blocks[block].start; pc < graph.blocks[block].end; ++pc) {
			const readers = usesAt.get(pc);
			if (readers !== undefined) for (const u of readers) useValues[u] = uses[u].cells.map(cell => current[cell]);
			const writers = definitionsAt.get(pc);
			if (writers === undefined) continue;
			// All dependencies refer to the instruction's incoming state.
			for (const d of writers) nodes[definitionNodes[d]].inputs = definitions[d].inputs.map(cell => current[cell]);
			for (const d of writers) write(definitions[d].cell, definitionNodes[d]);
		}
		for (const successor of graph.successors[block]) {
			const joins = phis.get(successor);
			if (joins === undefined) continue;
			const input = graph.predecessors[successor].indexOf(block);
			for (const [cell, value] of joins) nodes[value].inputs[input] = current[cell];
		}
		pending.push(~block);
		const children = graph.domChildren[block];
		for (let i = children.length - 1; i >= 0; --i) pending.push(children[i]);
	}
	return { nodes, definitionNodes, useValues };
}

/** Only actual observations retain definitions and phi chains. Additional
 * dependencies may be attached before this step, e.g. an allocation's
 * captured opaque-effect version. */
export function sparseEffectDependencies(nodes: readonly EffectNode[], roots: Iterable<number>) {
	const live = new Uint8Array(nodes.length), users: number[][] = nodes.map(() => []);
	const pending = [...roots];
	while (pending.length !== 0) {
		const id = pending.pop()!;
		if (id < 0 || live[id]) continue;
		live[id] = 1;
		for (const input of nodes[id].inputs) if (input >= 0) {
			users[input].push(id);
			pending.push(input);
		}
	}
	return { live, users };
}

export type EffectEpochCondition = { effect: number; before: number; established: number };

/** Own both epoch identities and their conditional clobbers. Dependencies
 * include the version at which a condition was established, so a chain of
 * overlapping lifetimes is evaluated once in dependency order. Only real
 * cycles need an optimistic local solve. Promoting an effect to opaque
 * removes its dependencies and can only split that component. */
export function effectEpochSolver(nodes: readonly EffectNode[], live: Uint8Array, effectUsers: readonly (readonly number[])[], cell: number,
	conditions: readonly EffectEpochCondition[]) {
	type Epoch = StronglyConnectedNode<Epoch> & { id: number; dependencies: Epoch[]; potential: Epoch[];
		condition?: EffectEpochCondition; region: number; owner: number };
	const epochs: Epoch[] = [], byId: (Epoch | undefined)[] = new Array(nodes.length);
	for (let id = 0; id < nodes.length; ++id) if (live[id] && nodes[id].cell === cell) {
		const epoch: Epoch = { id, dependencies: [], potential: [], region: 0, owner: -1,
			index: -1, lowlink: 0, component: -1, active: false };
		epochs.push(epoch); byId[id] = epoch;
	}
	for (const epoch of epochs) for (const input of nodes[epoch.id].inputs)
		if (input >= 0 && nodes[input].cell === cell) epoch.potential.push(byId[input]!);
	for (const condition of conditions) byId[condition.effect]!.condition = condition;
	for (const epoch of epochs) epoch.dependencies.push(...epoch.potential);
	const components = stronglyConnectedComponents(epochs);
	for (let owner = 0; owner < components.length; ++owner) for (const epoch of components[owner]) epoch.owner = owner;
	const parent = new Int32Array(nodes.length), queued = new Uint8Array(nodes.length);
	const users: number[][] = nodes.map(() => []), pendingPhis: number[] = [], active: Epoch[] = [];
	const pendingComponents: Epoch[][] = [], splitComponents: boolean[] = [];
	const updates = new IndexWorklist(components.length), previous = new Int32Array(nodes.length), opaque = new Uint8Array(nodes.length);
	const changed: number[] = [];
	let initialized = false;
	let nextRegion = 0;
	const find = (id: number): number => {
		let root = id;
		while (parent[root] !== root) root = parent[root];
		while (id !== root) { const next = parent[id]; parent[id] = root; id = next; }
		return root;
	};
	const resetTraversal = (epoch: Epoch): void => {
		epoch.index = epoch.component = -1; epoch.lowlink = 0; epoch.active = false;
	};
	const restoreDependencies = (epoch: Epoch, opaque: Uint8Array): void => {
		epoch.dependencies.length = 0;
		if (!opaque[epoch.id]) epoch.dependencies.push(...epoch.potential);
	};
	const rejects = (epoch: Epoch, values: Int32Array): boolean => {
		const condition = epoch.condition;
		return condition !== undefined && (values[condition.before] === 0 || values[condition.before] !== values[condition.established]);
	};
	// This is value canonicalization within one unresolved dependency SCC.
	// Every external value is already final. Conditions are tested only after
	// all phis settle, never against a partially updated incoming epoch.
	const solveCycle = (component: readonly Epoch[], values: Int32Array, opaque: Uint8Array): void => {
		const region = ++nextRegion;
		pendingPhis.length = active.length = 0;
		for (const epoch of component) {
			const id = epoch.id;
			epoch.region = region; parent[id] = id; values[id] = 0; users[id].length = 0; queued[id] = 0;
		}
		for (const { id } of component) if (nodes[id].definition >= 0 && !opaque[id]) parent[id] = find(nodes[id].inputs[0]);
		for (const { id } of component) if (nodes[id].definition === -2) {
			queued[id] = 1; pendingPhis.push(id);
			for (const input of nodes[id].inputs) if (input >= 0) {
				const root = find(input);
				if (byId[root]!.region === region) users[root].push(id);
			}
		}
		while (pendingPhis.length !== 0) {
			const id = pendingPhis.pop()!; queued[id] = 0;
			if (find(id) !== id) continue;
			let same = -1;
			for (const input of nodes[id].inputs) {
				if (input < 0) continue;
				const candidate = find(input);
				if (candidate === id) continue;
				if (same < 0) same = candidate;
				else if (same !== candidate) { same = -1; break; }
			}
			if (same < 0) continue;
			parent[id] = same;
			for (const user of users[id]) {
				if (byId[same]!.region === region) users[same].push(user);
				if (!queued[user]) { queued[user] = 1; pendingPhis.push(user); }
			}
			users[id].length = 0;
		}
		for (const epoch of component) {
			if (find(epoch.id) !== epoch.id) continue;
			resetTraversal(epoch); epoch.dependencies.length = 0;
			if (nodes[epoch.id].definition === -2) for (const input of nodes[epoch.id].inputs) {
				if (input < 0) continue;
				const target = find(input);
				if (target !== epoch.id) epoch.dependencies.push(byId[target]!);
			}
			active.push(epoch);
		}
		for (const joined of stronglyConnectedComponents(active)) {
			let common = 0, different = false;
			for (const epoch of joined) for (const input of epoch.dependencies) {
				if (input.region === region && input.component === epoch.component) continue;
				const value = values[input.id];
				if (common === 0) common = value;
				else if (common !== value) different = true;
			}
			for (const epoch of joined) values[epoch.id] = common !== 0 && !different ? common : epoch.id + 1;
		}
		for (const { id } of component) values[id] = values[find(id)];
		for (const epoch of component) {
			parent[epoch.id] = values[epoch.id] - 1;
			restoreDependencies(epoch, opaque);
		}
	};
	return (values: Int32Array, baseOpaque: Uint8Array, dirty: readonly number[]): readonly number[] => {
		changed.length = 0;
		if (!initialized) {
			for (let owner = 0; owner < components.length; ++owner) updates.add(owner);
			initialized = true;
		} else for (const id of dirty) updates.add(byId[id]!.owner);
		while (updates.length !== 0) {
			const owner = updates.take(), original = components[owner];
			// A newly pure numeric effect can restore edges removed by earlier
			// conditional clobbers. Reopen its original SCC, not a stale split.
			for (const epoch of original) {
				const id = epoch.id;
				previous[id] = values[id]; parent[id] = id; values[id] = 0; opaque[id] = baseOpaque[id];
				// A local Tarjan walk must not revisit another dependency component.
				epoch.index = 0; epoch.active = false;
				restoreDependencies(epoch, opaque);
			}
			pendingComponents.push(original);
			splitComponents.push(original.some(epoch => opaque[epoch.id] !== 0 && epoch.potential.length !== 0));
			while (pendingComponents.length !== 0) {
				const component = pendingComponents.pop()!, split = splitComponents.pop()!;
				if (component.length === 1 && !component[0].dependencies.includes(component[0])) {
					const epoch = component[0], id = epoch.id, node = nodes[id];
					if (!opaque[id] && rejects(epoch, values)) { opaque[id] = 1; epoch.dependencies.length = 0; }
					if (node.definition === -1 || opaque[id]) values[id] = id + 1;
					else if (node.definition >= 0) values[id] = values[node.inputs[0]];
					else {
						let common = 0, different = false;
						for (const input of node.inputs) if (input >= 0) {
							if (common === 0) common = values[input];
							else if (common !== values[input]) different = true;
						}
						values[id] = common !== 0 && !different ? common : id + 1;
					}
					parent[id] = values[id] - 1;
					continue;
				}
				if (split) {
					for (const epoch of component) resetTraversal(epoch);
					const parts = stronglyConnectedComponents(component);
					if (parts.length > 1) {
						for (let i = parts.length - 1; i >= 0; --i) {
							pendingComponents.push(parts[i]); splitComponents.push(false);
						}
						continue;
					}
				}
				solveCycle(component, values, opaque);
				let promoted = false;
				for (const epoch of component) if (!opaque[epoch.id] && rejects(epoch, values)) {
					opaque[epoch.id] = 1; epoch.dependencies.length = 0; promoted = true;
				}
				if (promoted) { pendingComponents.push(component); splitComponents.push(true); }
			}
			for (const { id } of original) if (values[id] !== previous[id]) {
				changed.push(id);
				for (const user of effectUsers[id]) {
					const target = byId[user];
					if (target !== undefined && target.owner !== owner) updates.add(target.owner);
				}
			}
		}
		return changed;
	};
}
