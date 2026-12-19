import { canonicalTableKey, type Value, valuePayload } from '../../../../machine/ts/spec/blua32/value';
import { isNil, valueInteger } from '../../../../machine/ts/machine/cpu/values/value';
import type { ResourceDomain } from '../../../common/resource';
import type { RuntimeInstalledSourceState } from '../../../runtime/sources';
import type { SuspendedGuestSession } from '../../../runtime/suspended_guest';
import type { QuickPickItem } from '../../services/quick_input/provider';
import { visitRuntimeComponents } from './runtime_components';
import { BehaviorRuntimeProperties, type RuntimeInspectionProperty } from './runtime_properties';

export type BehaviorTreeInstanceChoice = QuickPickItem & { readonly component: Value };

function behaviorTreeInstanceChoice(guest: SuspendedGuestSession, component: Value): BehaviorTreeInstanceChoice {
	return { label: guest.formatValue(guest.readStringMember(component, 'tree_id')),
		description: `COMPONENT ${guest.formatValue(guest.readStringMember(component, 'id_local'))}`,
		detail: `OWNER ${guest.formatValue(guest.readStringMember(guest.readStringMember(component, 'owner'), 'id'))}`, component };
}

/** Actual components, not registered programs or authored registrations with matching ids. */
export function readBehaviorTreeInstances(sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain) {
	const items: BehaviorTreeInstanceChoice[] = [];
	const available = visitRuntimeComponents(sources, guest, domain, 'cartlib/behaviour_tree/bt_component', component => {
		items.push(behaviorTreeInstanceChoice(guest, component));
	});
	return { available, items };
}

const BLACKBOARD_PRESENTATION = { prefix: 'BLACKBOARD / ' };
const EXECUTION_FIELDS = [
	['enabled', 'COMPONENT ENABLED'], ['_execution_waiting', 'WAITING FOR COMPLETION'],
	['_execution_request_pending', 'EXECUTION REQUESTED'], ['_active_service_count', 'ACTIVE SERVICE COUNT'],
	['_execution_state', 'EXECUTION MEMORY'], ['_active_services', 'SERVICE MEMORY'],
	['evaluate', 'EVALUATOR'], ['operand', 'OPERAND'], ['reset', 'RESET'],
] as const;

/** This component's stored layout names its values, including nil slots. Never use programs_by_id. */
export function inspectBehaviorTreeInstance(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, component: Value,
	properties = new BehaviorRuntimeProperties(sources, guest),
): RuntimeInspectionProperty[] {
	properties.field('component', 'id_local', 'COMPONENT', guest.readStringMember(component, 'id_local'));
	properties.field('owner', 'id', 'OWNER', guest.readStringMember(guest.readStringMember(component, 'owner'), 'id'));
	const board = guest.readStringMember(component, 'blackboard');
	if (isNil(board)) {
		properties.field('component', 'blackboard', 'BLACKBOARD', board, 'THIS COMPONENT HAS NO BLACKBOARD.');
	} else {
		const layout = guest.readStringMember(board, '_layout');
		const keys = valuePayload(guest.readStringMember(layout, 'keys'));
		const defaults = valuePayload(guest.readStringMember(layout, 'initial_values'));
		const valueSlots = valuePayload(guest.readStringMember(board, '_values'));
		const tables = guest.cpu.gc.tables;
		const keyCount = tables.length(keys);
		if (keyCount === 0) properties.text('BLACKBOARD', '{}', 'NO DECLARED KEYS.');
		// Selectors are distinct even when their display names coincide. Only
		// the last declaration owns the named watch, using Lua key equality.
		const lastSlot = new Map<Value, number>();
		for (let slot = 1; slot <= keyCount; slot++) {
			lastSlot.set(canonicalTableKey(tables.getInteger(keys, slot)), slot);
		}
		for (let slot = 1; slot <= keyCount; slot++) {
			const key = canonicalTableKey(tables.getInteger(keys, slot));
			const watchable = lastSlot.get(key) === slot;
			properties.entry(watchable ? 'blackboard' : 'blackboard-slot', watchable ? key : valueInteger(slot),
				tables.getInteger(valueSlots, slot), BLACKBOARD_PRESENTATION, `STORED SLOT ${slot}\nLOADED DEFAULT: `,
				tables.getInteger(defaults, slot), key, watchable);
		}
	}
	for (const [field, label] of EXECUTION_FIELDS) {
		properties.field('component', field, label, guest.readStringMember(component, field),
			field === '_execution_state' ? 'COMPILER-OWNED SLOTS, NOT AUTHORED NODE IDS.' : '');
	}
	return properties.finish();
}
