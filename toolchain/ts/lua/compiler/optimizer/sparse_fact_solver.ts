import { IndexWorklist } from '../../../collections/index_worklist';
import { stronglyConnectedComponents, type StronglyConnectedNode } from '../../../collections/strongly_connected_components';
import type { EffectNode } from './sparse_effect_ssa';

/** Scalar fact cells have exact acyclic transfers. A changed input only
 * reopens its users; a cyclic component restarts from bottom so old bits
 * cannot support themselves around a loop. Only stable changes leave it. */
export function sparseFactSolver(nodes: readonly EffectNode[], live: Uint8Array, users: readonly (readonly number[])[],
	effectCell: number, values: Int32Array, transfer: (id: number) => number) {
	const { components, owner, cyclic } = (() => {
		type Fact = StronglyConnectedNode<Fact> & { id: number; dependencies: Fact[] };
		const facts: Fact[] = [], byId: (Fact | undefined)[] = new Array(nodes.length);
		for (let id = 0; id < nodes.length; ++id) if (live[id] && nodes[id].cell !== effectCell) {
			const fact: Fact = { id, dependencies: [], index: -1, lowlink: 0, component: -1, active: false };
			facts.push(fact); byId[id] = fact;
		}
		for (const fact of facts) for (const input of nodes[fact.id].inputs) {
			const dependency = byId[input];
			if (dependency !== undefined) fact.dependencies.push(dependency);
		}
		const groups = stronglyConnectedComponents(facts), owner = new Int32Array(nodes.length).fill(-1);
		for (const fact of facts) owner[fact.id] = fact.component;
		return { components: groups.map(group => group.map(fact => fact.id)), owner,
			cyclic: Uint8Array.from(groups, group => +(group.length > 1 || group[0].dependencies.includes(group[0]))) };
	})();
	const updates = new IndexWorklist(components.length), previous = new Int32Array(nodes.length), queued = new Uint8Array(nodes.length);
	const pending: number[] = [], changed: number[] = [];
	let initialized = false;
	return (dirty: readonly number[]): readonly number[] => {
		changed.length = 0;
		if (!initialized) {
			for (let component = 0; component < components.length; ++component) updates.add(component);
			initialized = true;
		} else for (const id of dirty) updates.add(owner[id]);
		while (updates.length !== 0) {
			const component = updates.take(), group = components[component];
			for (const id of group) previous[id] = values[id];
			if (cyclic[component]) {
				pending.length = 0;
				for (const id of group) { values[id] = 0; queued[id] = 1; pending.push(id); }
				for (let cursor = 0; cursor < pending.length; ++cursor) {
					const id = pending[cursor]; queued[id] = 0;
					const next = transfer(id);
					if (next === values[id]) continue;
					values[id] = next;
					for (const user of users[id]) if (owner[user] === component && !queued[user]) {
						queued[user] = 1; pending.push(user);
					}
				}
			} else values[group[0]] = transfer(group[0]);
			for (const id of group) if (values[id] !== previous[id]) {
				changed.push(id);
				for (const user of users[id]) {
					const target = owner[user];
					if (target >= 0 && target !== component) updates.add(target);
				}
			}
		}
		return changed;
	};
}
