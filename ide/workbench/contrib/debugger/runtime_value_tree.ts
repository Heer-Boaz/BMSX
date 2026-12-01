import { ValueTag } from '../../../../machine/ts/machine/cpu/value';
import { observedKind, observedWord } from '../../../../toolchain/ts/firmware/observed_value';
import type { SuspendedGuestSession, SuspendedGuestValue } from '../../../runtime/suspended_guest';
import { runtimeValuePageLabel, runtimeValuePageSpan } from '../../../runtime/value_pages';
import type { WorkbenchPropertyElement, WorkbenchPropertyTree } from '../../ui/property_tree';
import { appendWorkbenchTreeNode, rebuildWorkbenchTreeRows, type WorkbenchTreeNode } from '../../ui/tree_view';
import type { ObservedValueKind } from '../../../../toolchain/ts/firmware/observed_value';

type Property = WorkbenchPropertyElement & { kind: 'group' | 'property'; value: string; description: string };
type Node = WorkbenchTreeNode<WorkbenchPropertyElement>;
type ValueRow = {
	tag?: ObservedValueKind;
	scalar?: number | string;
	page?: { first: number; last: number };
	seen: number;
	entries?: Map<ValueTag, Map<number | string, Node>>;
};
type EntryVisitor = (keyTag: ValueTag, keyScalar: number | string, label: string, entry: SuspendedGuestValue) => void;

/** A live variables tree retains typed keys and display state, never borrowed guest values. */
export class RuntimeValueTree {
	private readonly values = new WeakMap<Node, ValueRow>();
	private topologyChanged = false;
	private generation = 0;
	public constructor(private readonly tree: WorkbenchPropertyTree<WorkbenchPropertyElement>, private readonly guest: SuspendedGuestSession) {}

	public updateRoot(index: number, label: string, value: SuspendedGuestValue, description: string): void {
		let node = this.tree.roots[index];
		if (node === undefined) node = this.append(null, label);
		this.update(node, value, description);
	}

	public finish(rootCount: number): void {
		if (this.tree.roots.length !== rootCount) { this.tree.roots.length = rootCount; this.topologyChanged = true; }
		if (this.topologyChanged) {
			rebuildWorkbenchTreeRows(this.tree, this.tree.rows[this.tree.selectionIndex] ?? null);
			this.tree.textDirty = true;
			this.topologyChanged = false;
		}
	}

	private append(parent: Node | null, label: string): Node {
		this.topologyChanged = true;
		const node = appendWorkbenchTreeNode<WorkbenchPropertyElement>(this.tree, parent, { kind: 'property', label, value: '', description: '',
			warning: false, displayLabel: '', displayValue: '', displayValueLeft: 0 }, true);
		this.values.set(node, { seen: 0 });
		return node;
	}

	private update(node: Node, value: SuspendedGuestValue, description: string): void {
		const row = this.values.get(node)!, tag = observedKind(value), scalar = this.guest.identityScalar(value, tag);
		const changed = row.tag !== tag || row.scalar !== scalar;
		if (changed) {
			row.tag = tag; row.scalar = scalar; row.entries?.clear();
			if (node.children.length !== 0) { node.children.length = 0; this.topologyChanged = true; }
		}
		const element = node.element as Property;
		let cycle = false;
		const container = tag === ValueTag.Table || tag === ValueTag.Record || tag === ValueTag.Array;
		if (container) for (let parent = node.parent; parent !== null; parent = parent.parent) {
			const ancestor = this.values.get(parent)!;
			if (ancestor.tag === tag && ancestor.scalar === scalar) { cycle = true; break; }
		}
		const display = container ? `${this.guest.previewValue(value, 1, 3)}${cycle ? ' (cycle)' : ''}`
			: changed || element.value === '' ? this.guest.formatValue(value) : element.value;
		if (element.value !== display || element.description !== description) {
			element.value = display; element.description = description;
			this.tree.textDirty = true;
		}
		element.kind = container ? 'group' : 'property';
		node.expandable = container && !cycle;
		if (!node.expandable || node.collapsed) return;
		if (tag === ValueTag.Array) {
			const array = observedWord(value);
			this.readArrayPage(node, array, 0, this.guest.records.fieldCount(array));
		} else this.readEntries(node, visit => {
			if (tag === ValueTag.Record) this.guest.records.visitFields(observedWord(value), (name, entry) => visit(ValueTag.String, name, name, entry));
			else this.guest.visitTableEntries(value, (key, entry) => {
				const keyTag = observedKind(key), keyScalar = this.guest.identityScalar(key, keyTag), text = this.guest.formatValue(key);
				visit(keyTag, keyScalar, keyTag === ValueTag.String ? text : `[${text}${keyTag === ValueTag.Table ? ` #${keyScalar}` : ''}]`, entry);
			});
		});
	}

	private readArrayPage(node: Node, array: number, first: number, last: number): void {
		const span = runtimeValuePageSpan(last - first);
		if (span === 1) {
			this.readEntries(node, visit => this.guest.records.visitFields(array,
				(name, entry) => visit(ValueTag.String, name, name, entry), first, last, true));
			return;
		}
		this.values.get(node)!.entries?.clear();
		let count = 0;
		for (let start = first; start < last; start += span) {
			const end = Math.min(start + span, last);
			let child = node.children[count];
			const page = child === undefined ? undefined : this.values.get(child)!.page;
			if (page?.first !== start || page.last !== end) {
				child = this.append(node, runtimeValuePageLabel(start, end));
				this.values.get(child)!.page = { first: start, last: end };
				(child.element as Property).kind = 'group';
				child.expandable = true;
			}
			if (node.children[count] !== child) { node.children[count] = child; this.topologyChanged = true; }
			count++;
			if (!child.collapsed) this.readArrayPage(child, array, start, end);
		}
		if (node.children.length !== count) { node.children.length = count; this.topologyChanged = true; }
	}

	private readEntries(node: Node, read: (visit: EntryVisitor) => void): void {
		const row = this.values.get(node)!;
		const entries = row.entries ??= new Map<ValueTag, Map<number | string, Node>>();
		const generation = ++this.generation;
		let count = 0;
		read((keyTag, keyScalar, label, entry) => {
			let byScalar = entries.get(keyTag);
			if (byScalar === undefined) { byScalar = new Map(); entries.set(keyTag, byScalar); }
			let child = byScalar.get(keyScalar);
			if (child === undefined) {
				child = this.append(node, label);
				byScalar.set(keyScalar, child);
			}
			this.values.get(child)!.seen = generation;
			if (node.children[count] !== child) { node.children[count] = child; this.topologyChanged = true; }
			count++;
			this.update(child, entry, this.guest.formatValue(entry));
		});
		if (node.children.length !== count) { node.children.length = count; this.topologyChanged = true; }
		for (const [keyTag, byScalar] of entries) {
			for (const [keyScalar, child] of byScalar) if (this.values.get(child)!.seen !== generation) byScalar.delete(keyScalar);
			if (byScalar.size === 0) entries.delete(keyTag);
		}
	}
}
