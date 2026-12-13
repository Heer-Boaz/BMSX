import { canonicalTableKey, valueTag, ValueTag, type Value, valuePayload } from '../../../../machine/ts/spec/blua32/value';
import { asInteger, isNil, valueTypeNameForLuaTag } from '../../../../machine/ts/machine/cpu/values/value';
import type { RuntimeSourceState } from '../../../runtime/sources';
import type { ResourceDomain } from '../../../common/resource';
import { readRuntimeLuaModuleCapture, readRuntimeLuaModuleExport } from '../../../runtime/lua_inspection';
import type { SuspendedGuestSession, SuspendedValueIdentity } from '../../../runtime/suspended_guest';
import { SuspendedValuePresentation } from '../../../runtime/value_presentation';
import { visitRuntimeComponents } from '../behavior_lens/runtime_components';
import type { QuickPickItem } from '../../services/quick_input/provider';
import { appendWorkbenchTreeNode, rebuildWorkbenchTreeRows } from '../../ui/tree_view';
import type { WorkbenchPropertyElement } from '../../ui/property_tree';
import type { LuaProgramInput } from './editor_input';
import { RuntimeValueTree } from '../debugger/runtime_value_tree';

export type ProgramInstanceChoice = QuickPickItem & { readonly identity: SuspendedValueIdentity };
type LiveProperty = WorkbenchPropertyElement & { value: string };
type ReceiptRow = { readonly element: LiveProperty; applied: boolean };
const INPUT_FIELDS = ['clock_source', 'source_program', 'params', 'program', 'binding_latch', 'last_frame', 'custom_matches', 'queued_command_count', 'queued_event_count'] as const;
const INPUT_DESCRIPTIONS = ['Guest clock source.', 'Immutable authored definition; structural edits install a new definition.', 'Instance parameters resolved when input bindings are admitted.', 'Instance bindings and shared admitted definition/evaluator.',
	'Current binding latch values.', 'Last evaluated guest input frame.', 'Custom matcher results.', 'Commands queued by input evaluation.', 'Events queued by input evaluation.'] as const;

function progressionRuntimes(sources: RuntimeSourceState, guest: SuspendedGuestSession, domain: ResourceDomain): Value | undefined {
	const module = readRuntimeLuaModuleExport(sources, guest, domain, 'cartlib/progression');
	if (module.kind !== 'value' || isNil(module.value)) return;
	const captured = readRuntimeLuaModuleCapture(sources, guest, domain, 'cartlib/progression', guest.readStringMember(module.value, 'mount'), 'runtime_by_ctx');
	if (captured.kind === 'value') return captured.value;
}

export function readProgramInstances(sources: RuntimeSourceState, guest: SuspendedGuestSession, domain: ResourceDomain, kind: LuaProgramInput['programKind']): ProgramInstanceChoice[] {
	const items: ProgramInstanceChoice[] = [];
	if (kind === 'progression') {
		const runtimes = progressionRuntimes(sources, guest, domain);
		if (runtimes !== undefined) {
			const context = new SuspendedValuePresentation(guest, 'summary');
			guest.visitTableEntries(runtimes, (ctx, rt) => {
				const identity = guest.identity(ctx);
				items.push({ label: context.update(ctx), description: `Mounted ${valueTypeNameForLuaTag(identity.tag)} context`,
					detail: `Revision ${guest.formatValue(guest.readStringMember(guest.readStringMember(rt, 'state'), 'revision'))}`, identity });
			});
		}
	} else visitRuntimeComponents(sources, guest, domain, 'cartlib/input/actioneffect/actioneffect_component', component => {
		items.push({ label: guest.formatValue(guest.readStringMember(component, 'id_local')), description: 'INPUT COMPONENT',
			detail: `Owner ${guest.formatValue(guest.readStringMember(guest.readStringMember(component, 'owner'), 'id'))}`, identity: guest.identity(component) });
	});
	return items;
}

/** No borrowed table survives this read. Program topology is retained until its real identity changes. */
export class LuaProgramRuntimeProjection {
	private readonly stateRows: { readonly slot: number; readonly element: LiveProperty }[] = [];
	private readonly receipts = new Map<ValueTag, Map<number | string, ReceiptRow[]>>();
	private readonly receiptRows: ReceiptRow[] = [];
	private inputValues: RuntimeValueTree | undefined;
	public constructor(private readonly sources: RuntimeSourceState, private readonly guest: SuspendedGuestSession) {}
	public resolve(input: LuaProgramInput): void {
		input.liveDirty = true;
		this.refresh(input);
	}
	public refresh(input: LuaProgramInput, reconcileBookmark = false): void {
		if (!reconcileBookmark && (!input.liveVisible || !input.liveDirty)) return;
		input.liveDirty = false;
		const identity = input.instance, domain = input.runtimeDomain;
		if (domain !== undefined && (domain === -1 ? this.sources.currentBlua32Media.system : this.sources.currentBlua32Media.cartridge) !== input.runtimeImage) {
			input.instance = undefined;
			input.live.roots.length = 0;
			rebuildWorkbenchTreeRows(input.live, null);
			input.status = 'Selected execution attachment was replaced. Choose a live instance again.';
			return;
		}
		if (identity === undefined || domain === undefined) { input.status = 'Choose a live instance. Authored programs are not runtime contexts.'; return; }
		let instance: Value | undefined;
		if (input.programKind === 'progression') {
			const runtimes = progressionRuntimes(this.sources, this.guest, domain);
			if (runtimes !== undefined) this.guest.visitTableEntries(runtimes, (ctx, rt) => {
				if (this.guest.matchesIdentity(ctx, identity)) instance = rt;
			});
		} else visitRuntimeComponents(this.sources, this.guest, domain,
			'cartlib/input/actioneffect/actioneffect_component', component => { if (this.guest.matchesIdentity(component, identity)) instance = component; });
		if (instance === undefined) {
			input.instance = undefined;
			input.live.roots.length = 0;
			rebuildWorkbenchTreeRows(input.live, null);
			input.status = 'Selected instance is no longer mounted.';
			return;
		}
		const guest = this.guest;
		if (input.programKind === 'input') {
			this.inputValues ??= new RuntimeValueTree(input.live, guest);
			for (let i = 0; i < INPUT_FIELDS.length; i++) {
				const value = guest.readStringMember(instance, INPUT_FIELDS[i]);
				this.inputValues.updateRoot(i, INPUT_FIELDS[i], value, INPUT_DESCRIPTIONS[i]);
			}
			this.inputValues.finish(INPUT_FIELDS.length);
			input.status = `LIVE INPUT / ${input.instanceLabel} / compiled program, latch state and queued commands`;
			return;
		}
		const program = guest.readStringMember(instance, 'program');
		const programHashId = guest.identityScalar(program, ValueTag.Table);
		const state = guest.readStringMember(instance, 'state');
		const stateHashId = guest.identityScalar(state, ValueTag.Table);
		const revision = asInteger(guest.readStringMember(state, 'revision'));
		const changedProgram = input.programHashId !== programHashId || input.stateHashId !== stateHashId;
		const changedState = changedProgram || input.stateRevision !== revision;
		if (changedProgram) {
			input.programHashId = programHashId;
			input.stateHashId = stateHashId;
			input.live.roots.length = 0;
			this.stateRows.length = 0;
			this.receipts.clear(); this.receiptRows.length = 0;
			const keys = guest.readStringMember(guest.readStringMember(state, 'program'), 'key2idx');
			guest.visitTableEntries(keys, (key, slot) => {
				this.stateRows.push({ slot: asInteger(slot), element: this.append(input, guest.formatValue(key), '') });
			});
			const rulesByEvent = valuePayload(guest.readStringMember(program, 'rules_by_event'));
			guest.visitTableEntries(guest.readStringMember(program, 'event_names'), (_index, event) => {
				const rules = guest.cpu.gc.tables.get(rulesByEvent, event);
				guest.visitTableEntries(rules, (_index, rule) => {
					const id = guest.readStringMember(rule, 'id');
					const element = this.append(input, `${guest.formatValue(id)} / ${guest.formatValue(event)}`, '',
						guest.previewValue(rule, 3, 32));
					if (guest.isTruthy(guest.readStringMember(rule, 'apply_once'))) {
						const identity = guest.identity(canonicalTableKey(id));
						let byScalar = this.receipts.get(identity.tag);
						if (byScalar === undefined) { byScalar = new Map(); this.receipts.set(identity.tag, byScalar); }
						let rows = byScalar.get(identity.scalar);
						if (rows === undefined) { rows = []; byScalar.set(identity.scalar, rows); }
						const row = { element, applied: false };
						rows.push(row); this.receiptRows.push(row);
					} else element.value = 'repeatable';
				});
			});
			rebuildWorkbenchTreeRows(input.live, null);
			input.live.textDirty = true;
		}
		if (changedState) {
			const values = valuePayload(guest.readStringMember(state, 'values'));
			for (const row of this.stateRows) this.setValue(input, row.element, guest.formatValue(guest.cpu.gc.tables.getInteger(values, row.slot)));
		}
		for (const row of this.receiptRows) row.applied = false;
		guest.visitTableEntries(guest.readStringMember(state, 'apply_done'), (id, value) => {
			const key = canonicalTableKey(id), tag = valueTag(key), rows = this.receipts.get(tag)?.get(guest.identityScalar(key, tag));
			if (rows !== undefined) for (const row of rows) row.applied = guest.isTruthy(value);
		});
		for (const row of this.receiptRows) this.setValue(input, row.element, row.applied ? 'apply_once: done' : 'apply_once: pending');
		input.stateRevision = revision;
		if (changedState) input.status = `LIVE PROGRESSION / ${input.instanceLabel} / state revision ${revision} / ${this.stateRows.length} keys`;
	}
	private setValue(input: LuaProgramInput, row: LiveProperty, value: string): void {
		if (row.value === value) return;
		row.value = value;
		input.live.textDirty = true;
	}
	private append(input: LuaProgramInput, label: string, value: string, description = ''): LiveProperty {
		const element: LiveProperty = { kind: 'property', label, value, description, warning: false, displayLabel: '', displayValue: '', displayValueLeft: 0 };
		appendWorkbenchTreeNode(input.live, null, element);
		return element;
	}
}
