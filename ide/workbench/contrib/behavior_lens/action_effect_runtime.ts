import { ValueTag } from '../../../../machine/ts/machine/cpu/value';
import { observedNil, observedIsString, type ObservedValue } from '../../../../toolchain/ts/firmware/observed_value';
import type { ResourceDomain } from '../../../common/resource';
import type { RuntimeInstalledSourceState } from '../../../runtime/sources';
import type { SuspendedGuestSession, SuspendedGuestValue } from '../../../runtime/suspended_guest';
import type { QuickPickItem } from '../../services/quick_input/provider';
import { ACTION_EFFECT_FIELDS } from './action_effect_fields';
import { findRuntimeComponent, visitRuntimeComponents } from './runtime_components';
import { BehaviorRuntimeProperties, type RuntimeInspectionProperty } from './runtime_properties';

/** Borrowed within one suspended read. Never saved in an editor input. */
export type ActionEffectInstance = {
	readonly component: ObservedValue;
	readonly effect: ObservedValue;
	readonly key: SuspendedGuestValue;
};
export type ActionEffectInstanceChoice = QuickPickItem & ActionEffectInstance;

export function findActionEffectInstance(sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain, componentHashId: number, effectHashId: number): ActionEffectInstance | undefined {
	const component = findRuntimeComponent(sources, guest, domain, 'cartlib/actioneffects/actioneffect_component', componentHashId);
	if (component === undefined) return undefined;
	let result: ActionEffectInstance | undefined;
	guest.visitTableEntries(guest.readStringMember(component, 'effects'), (key, value) => {
		const effect = value;
		if (guest.identityScalar(effect, ValueTag.Table) === effectHashId) result = { component, key, effect };
	});
	return result;
}

function actionEffectInstanceChoice(guest: SuspendedGuestSession, component: ObservedValue, key: SuspendedGuestValue, effect: ObservedValue): ActionEffectInstanceChoice {
	return { label: guest.formatValue(key), description: `COMPONENT ${guest.formatValue(guest.readStringMember(component, 'id'))}`,
		detail: `OWNER ${guest.formatValue(guest.readStringMember(guest.readStringMember(component, 'owner'), 'id'))}`, component, key, effect };
}

/** The actual type index, not a source registration scan or a heap-wide discovery walk. */
export function readActionEffectInstances(sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain) {
	const items: ActionEffectInstanceChoice[] = [];
	const available = visitRuntimeComponents(sources, guest, domain, 'cartlib/actioneffects/actioneffect_component', component => {
		guest.visitTableEntries(guest.readStringMember(component, 'effects'), (key, effect) => {
			items.push(actionEffectInstanceChoice(guest, component, key, effect));
		});
	});
	return { available, items };
}

const INSTANCE_FIELDS = [
	['active_count', 'ACTIVE COUNT'], ['cooldown_until_ms', 'COOLDOWN UNTIL (MS)'],
	['next_execution_ms', 'NEXT EXECUTION (MS)'], ['cooldown_pending', 'COOLDOWN PENDING'],
	['pending_cooldown_ms', 'PENDING DURATION (MS)'],
] as const;

/** One selected instance is formatted once. Paint/scroll never read the guest or evaluate a callback. */
export function inspectActionEffectInstance(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, choice: ActionEffectInstance,
	properties = new BehaviorRuntimeProperties(sources, guest),
): RuntimeInspectionProperty[] {
	const owner = guest.readStringMember(choice.component, 'owner');
	const world = guest.readStringMember(owner, 'world');
	// Values remain independently refreshable; the definition follows in the same document.
	properties.field('component', 'id', 'COMPONENT', guest.readStringMember(choice.component, 'id'));
	properties.field('owner', 'id', 'OWNER', guest.readStringMember(owner, 'id'));
	properties.field('world', 'gameplay_time_ms', 'GAMEPLAY TIME (MS)', guest.readStringMember(world, 'gameplay_time_ms'));
	for (const [field, label] of INSTANCE_FIELDS) {
		const value = guest.readStringMember(choice.effect, field);
		if (!observedNil(value)) properties.field('instance', field, label, value);
	}
	return inspectActionEffectDefinition(sources, guest, guest.readStringMember(choice.effect, 'definition'), guest.formatValue(choice.key), properties);
}

/** Shared property projection for a registry entry or an instance's own retained definition. */
export function inspectActionEffectDefinition(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, definition: ObservedValue, id: string, properties = new BehaviorRuntimeProperties(sources, guest),
): RuntimeInspectionProperty[] {
	properties.text('LOADED DEFINITION', id,
		'THE SELECTED RETAINED DEFINITION. NOT A MATCH TO THE OPEN AUTHORED REGISTRATION.');
	guest.visitTableEntries(definition, (key, value) => {
		const metadata = observedIsString(key) ? ACTION_EFFECT_FIELDS.get(guest.formatValue(key)) : undefined;
		properties.entry('definition', key, value, metadata);
	});
	return properties.finish();
}
