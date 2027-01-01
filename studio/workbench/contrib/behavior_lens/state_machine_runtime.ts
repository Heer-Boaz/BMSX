import { ValueTag, type Value, valuePayload } from 'bmsx-spec/blua32/value';
import { isNil, valueInteger, valueNil } from 'bmsx-machine/machine/cpu/values/value';
import type { ResourceDomain } from '../../../common/resource';
import type { RuntimeInstalledSourceState } from '../../../runtime/sources';
import type { SuspendedGuestSession, SuspendedGuestValue } from '../../../runtime/suspended_guest';
import type { QuickPickItem } from '../../services/quick_input/provider';
import { runtimeStateRecord } from '../actor_lab/runtime';
import { findRuntimeComponent, visitRuntimeComponents } from './runtime_components';
import { BehaviorRuntimeProperties, type RuntimeInspectionProperty } from './runtime_properties';
import type { BehaviorDefinitionChoice } from './runtime_definitions';

/** Both choices borrow actual instances, never inferred source/definition ids. */
export type StateMachineInstance = { readonly component: Value; readonly machine: Value };
export type StateMachineInstanceChoice = QuickPickItem & StateMachineInstance;
export type StateMachineStateChoice = QuickPickItem & { readonly state: Value };

export function findStateMachineState(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain,
	componentHashId: number, machineHashId: number, stateHashId: number,
): { machine: StateMachineInstance; state: Value } | undefined {
	const component = findRuntimeComponent(sources, guest, domain, 'cartlib/fsm/fsm_component', componentHashId);
	if (component === undefined) return undefined;
	let result: { machine: StateMachineInstance; state: Value } | undefined;
	const machines = valuePayload(guest.readStringMember(component, '_machines'));
	for (let index = 1, length = guest.cpu.gc.tables.length(machines); index <= length; index++) {
		const machine = guest.cpu.gc.tables.getInteger(machines, index);
		if (guest.identityScalar(machine, ValueTag.Table) !== machineHashId) continue;
		visitStateMachineDefinitions(guest, guest.readStringMember(machine, 'definition'), state => {
			if (guest.identityScalar(state, ValueTag.Table) === stateHashId) result = { machine: { component, machine }, state };
		});
		break;
	}
	return result;
}

function stateMachineInstanceChoice(guest: SuspendedGuestSession, component: Value, key: SuspendedGuestValue, machine: Value): StateMachineInstanceChoice {
	return { label: guest.formatValue(key), description: `COMPONENT ${guest.formatValue(guest.readStringMember(component, 'id_local'))}`,
		detail: `OWNER ${guest.formatValue(guest.readStringMember(guest.readStringMember(component, 'owner'), 'id'))}`, component, machine };
}

function stateMachineStateChoice(guest: SuspendedGuestSession, machine: Value, state: Value): StateMachineStateChoice {
	const record = runtimeStateRecord(guest, machine, state);
	const current = isNil(record) ? valueNil() : guest.readStringMember(record, 'current_id');
	return { label: stateMachineDefinitionName(guest, state),
		description: isNil(current) ? '' : `CURRENT CHILD: ${guest.formatValue(current)}`, detail: '', state };
}

export function readStateMachineInstances(sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain) {
	const items: StateMachineInstanceChoice[] = [];
	const available = visitRuntimeComponents(sources, guest, domain, 'cartlib/fsm/fsm_component', component => {
		const machines = valuePayload(guest.readStringMember(component, '_machines'));
		for (let index = 1, length = guest.cpu.gc.tables.length(machines); index <= length; index++) {
			const machine = guest.cpu.gc.tables.getInteger(machines, index);
			items.push(stateMachineInstanceChoice(guest, component, guest.readStringMember(guest.readStringMember(machine, 'definition'), 'id'), machine));
		}
	});
	return { available, items };
}

/** Only the chosen machine's retained hierarchy. No traversal of other actors' states or parent/root links. */
export function readStateMachineStates(guest: SuspendedGuestSession, machine: Value): StateMachineStateChoice[] {
	const items: StateMachineStateChoice[] = [];
	visitStateMachineDefinitions(guest, guest.readStringMember(machine, 'definition'), state => items.push(stateMachineStateChoice(guest, machine, state)));
	return items;
}

export function readStateMachineDefinitionStates(guest: SuspendedGuestSession, root: Value): BehaviorDefinitionChoice[] {
	const items: BehaviorDefinitionChoice[] = [];
	visitStateMachineDefinitions(guest, root, definition => {
		items.push({ label: stateMachineDefinitionName(guest, definition), description: '', detail: '', definition });
	});
	return items;
}

/** The name `cartlib/fsm/fsm.lua:describe_state` gives: 'machine:/state/child'. */
function stateMachineDefinitionName(guest: SuspendedGuestSession, definition: Value): string {
	let path = '';
	for (let parent = guest.readStringMember(definition, 'parent'); !isNil(parent); parent = guest.readStringMember(definition, 'parent')) {
		path = `/${guest.formatValue(guest.readStringMember(definition, 'id'))}${path}`;
		definition = parent;
	}
	const machine = guest.formatValue(guest.readStringMember(definition, 'id'));
	return path === '' ? machine : `${machine}:${path}`;
}

/** Follow the one shared hierarchy, not parent backlinks. */
function visitStateMachineDefinitions(guest: SuspendedGuestSession, definition: Value, visit: (definition: Value) => void): void {
	visit(definition);
	const states = guest.readStringMember(definition, 'states');
	if (!isNil(states)) guest.visitTableEntries(states, (_id, child) => visitStateMachineDefinitions(guest, child, visit));
}

/** The state a transition goes to, or the cart function inside a `{ decide }` record. */
function transitionTarget(guest: SuspendedGuestSession, transition: Value): Value {
	if (!guest.isTruthy(transition)) return transition;
	const decide = guest.readStringMember(transition, 'decide');
	return isNil(decide) ? transition : decide;
}

const DIRECT_PRESENTATION = { prefix: 'ON ', suffix: ' / EXECUTION TARGET' };
const EVENT_PRESENTATION = { prefix: 'LISTEN ', suffix: ' / EXECUTION TARGET' };
const INPUT_PRESENTATION = { prefix: 'INPUT ', suffix: ' / EXECUTION TARGET' };
const DEFINITION_FIELDS = [
	['clock_source', 'CLOCK MASK'],
	['initial', 'INITIAL CHILD'], ['is_concurrent', 'CONCURRENT'], ['states', 'LOADED CHILDREN'],
	['tags', 'STATE TAGS'], ['actioneffects', 'ACTIONEFFECTS'],
	['entering_state', 'ENTER'], ['update', 'UPDATE'], ['exiting_state', 'EXIT'],
	['can_enter', 'ENTER GUARD'], ['can_exit', 'EXIT GUARD'],
	['input_eval_first', 'INPUT BEFORE UPDATE'],
	['timelines', 'TIMELINES'], ['tag_derivations', 'TAG DERIVATIONS'],
] as const;

export function inspectStateMachineState(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, machine: StateMachineInstance, state: Value,
	properties = new BehaviorRuntimeProperties(sources, guest),
): RuntimeInspectionProperty[] {
	properties.field('component', 'id_local', 'COMPONENT', guest.readStringMember(machine.component, 'id_local'));
	properties.field('owner', 'id', 'OWNER', guest.readStringMember(guest.readStringMember(machine.component, 'owner'), 'id'));
	properties.field('component', '_started', 'COMPONENT STARTED', guest.readStringMember(machine.component, '_started'));
	properties.field('component', 'enabled', 'COMPONENT ENABLED', guest.readStringMember(machine.component, 'enabled'));
	const record = runtimeStateRecord(guest, machine.machine, state);
	if (!isNil(record)) {
		properties.field('instance', 'current_id', 'CURRENT CHILD', guest.readStringMember(record, 'current_id'),
			'THE STORED SELECTION, NOT A CLAIM THAT ITS ANCESTORS OR OWNER ARE RUNNING.');
	}
	return inspectStateMachineDefinition(sources, guest, state, properties);
}

export function inspectStateMachineDefinition(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, definition: Value, properties = new BehaviorRuntimeProperties(sources, guest),
): RuntimeInspectionProperty[] {
	properties.field('definition', 'id', 'LOADED DEFINITION', guest.readStringMember(definition, 'id'),
		'THE SELECTED RETAINED DEFINITION. NOT A MATCH TO THE OPEN AUTHORED REGISTRATION.');
	for (const [field, label] of DEFINITION_FIELDS) {
		const value = guest.readStringMember(definition, field);
		if (!isNil(value)) properties.field('definition', field, label, value);
	}
	const on = guest.readStringMember(definition, 'on');
	if (!isNil(on)) guest.visitTableEntries(on, (name, transition) => {
		properties.entry('on', name, transitionTarget(guest, transition), DIRECT_PRESENTATION, 'DIRECT INPUT. COMPILED TRANSITION, NOT A PREDICTED DESTINATION.');
	});
	const listen = guest.readStringMember(definition, 'listen');
	if (!isNil(listen)) {
		const emitters = guest.readStringMember(definition, 'listen_emitters');
		guest.visitTableEntries(listen, (name, transition) => {
			const emitter = isNil(emitters) ? emitters : guest.cpu.gc.tables.get(valuePayload(emitters), name);
			properties.entry('listen', name, transitionTarget(guest, transition), EVENT_PRESENTATION, `COMPILED TRANSITION. NOT AN AUTHORED PATH OR PREDICTED DESTINATION.\nEMITTER: ${guest.formatValue(emitter)} (NIL IS THE ACTOR ITSELF, FALSE IS ANY)`);
		});
	}
	const patternValue = guest.readStringMember(definition, 'input_patterns');
	if (!isNil(patternValue)) {
		const patterns = valuePayload(patternValue);
		const transitions = valuePayload(guest.readStringMember(definition, 'input_transitions'));
		for (let i = 1, length = guest.cpu.gc.tables.length(patterns); i <= length; i += 1) {
			properties.entry('input', valueInteger(i), transitionTarget(guest, guest.cpu.gc.tables.getInteger(transitions, i)), INPUT_PRESENTATION,
				'COMPILED TRANSITION. THE ORIGINAL HANDLER TABLE IS NO LONGER RETAINED.', undefined, guest.cpu.gc.tables.getInteger(patterns, i));
		}
	}
	return properties.finish();
}
