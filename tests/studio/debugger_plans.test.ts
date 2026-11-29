import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	RuntimeDebuggerPlanResult,
	RuntimeDebuggerPlanManager,
	type RuntimeDebuggerControlPlan,
} from '../../ide/runtime/debugger_plans';
import { createFrameRuntime } from '../helpers/frame_runtime';

function controlPlan(
	events: string[],
	name: string,
	result: RuntimeDebuggerPlanResult,
): RuntimeDebuggerControlPlan {
	return {
		honorUserStops: false,
		executionDomainMask: 2,
		preMaskableInterruptDomainMask: 2,
		shouldStop: (domain, pc) => domain === 0 && pc === 12,
		willExecute: () => events.push(`${name}:will`),
		didExecute: () => {
			events.push(`${name}:did`);
			return result;
		},
		didFault: () => {
			events.push(`${name}:fault`);
			return RuntimeDebuggerPlanResult.Complete;
		},
		discard: () => events.push(`${name}:discard`),
	};
}

test('workbench evaluation suspension retains its plan and mutation ownership', () => {
	const events: string[] = [];
	const plans = new RuntimeDebuggerPlanManager(createFrameRuntime().machine.cpu);
	plans.pushControlPlan(controlPlan(events, 'call', RuntimeDebuggerPlanResult.Active), 'workbench');
	assert.equal(plans.workbenchControlActive, true);
	assert.equal(plans.workbenchExecutionRequested, true);
	plans.setControlSuspended(true);
	assert.equal(plans.controlSuspended, true);
	assert.equal(plans.controlExecutionRequested, false);
	assert.equal(plans.workbenchExecutionRequested, false);
	assert.equal(plans.mutationActive, true);
	assert.equal(plans.shouldStop(0, 44), true);
	assert.deepEqual(events, [], 'pausing does not discard or unwind the operation');
	plans.setControlSuspended(false);
	assert.equal(plans.shouldStop(0, 44), false);
	assert.equal(plans.workbenchExecutionRequested, true);
	plans.discardAll();
	assert.equal(plans.workbenchControlActive, false);
	assert.equal(plans.controlSuspended, false);
	assert.equal(plans.controlExecutionRequested, false);
	assert.deepEqual(events, ['call:discard']);

	plans.pushControlPlan(controlPlan(events, 'recovery', RuntimeDebuggerPlanResult.Complete));
	assert.equal(plans.controlExecutionRequested, true);
	assert.equal(plans.workbenchExecutionRequested, false, 'recovery keeps the ordinary foreground execution policy');
	plans.didExecute();
	assert.equal(plans.controlExecutionRequested, false);
});

test('a faulted retained evaluation requires explicit recovery rather than running behind the editor', () => {
	const plans = new RuntimeDebuggerPlanManager(createFrameRuntime().machine.cpu);
	const plan = controlPlan([], 'call', RuntimeDebuggerPlanResult.Active);
	plan.didFault = () => RuntimeDebuggerPlanResult.Active;
	plans.pushControlPlan(plan, 'workbench');
	plans.didFault();
	assert.equal(plans.controlSuspended, true);
	assert.equal(plans.workbenchExecutionRequested, false);
	assert.equal(plans.mutationActive, true);
	plans.pushControlPlan(controlPlan([], 'recovery', RuntimeDebuggerPlanResult.Complete));
	assert.equal(plans.controlSuspended, false);
	assert.equal(plans.controlExecutionRequested, true);
});

test('runtime debugger control plans own replacement, execution, and fault lifecycles', () => {
	const events: string[] = [];
	const plans = new RuntimeDebuggerPlanManager(createFrameRuntime().machine.cpu);
	plans.pushControlPlan(controlPlan(events, 'first', RuntimeDebuggerPlanResult.Active));
	assert.equal(plans.willExecute(), false);
	assert.equal(plans.didExecute(), false);
	plans.pushControlPlan(controlPlan(events, 'second', RuntimeDebuggerPlanResult.Complete));

	assert.equal(plans.controlActive, true);
	assert.equal(plans.executionDomainMask, 2);
	assert.equal(plans.preMaskableInterruptDomainMask, 2);
	assert.equal(plans.shouldStop(0, 12), true);
	assert.equal(plans.willExecute(), false);
	assert.equal(plans.didExecute(), true);
	assert.equal(plans.controlActive, false);
	assert.deepEqual(events, [
		'first:will',
		'first:did',
		'first:discard',
		'second:will',
		'second:did',
	]);

	plans.pushControlPlan(controlPlan(events, 'faulted', RuntimeDebuggerPlanResult.Active));
	assert.equal(plans.didFault(), true);
	assert.equal(plans.controlActive, false);
	assert.deepEqual(events, [
		'first:will',
		'first:did',
		'first:discard',
		'second:will',
		'second:did',
		'faulted:fault',
	]);
});

test('completed control plan publishes a binding change after its hook drops the masks', () => {
	let executionDomainMask = 2;
	const plan: RuntimeDebuggerControlPlan = {
		honorUserStops: false,
		get executionDomainMask() {
			return executionDomainMask;
		},
		get preMaskableInterruptDomainMask() {
			return executionDomainMask;
		},
		shouldStop: () => {
			executionDomainMask = 0;
			return true;
		},
		willExecute: () => {},
		didExecute: () => RuntimeDebuggerPlanResult.Complete,
		didFault: () => RuntimeDebuggerPlanResult.Complete,
		discard: () => {},
	};
	const plans = new RuntimeDebuggerPlanManager(createFrameRuntime().machine.cpu);
	plans.pushControlPlan(plan);

	assert.equal(plans.shouldStop(0, 12), true);
	assert.equal(plans.executionDomainMask, 0);
	assert.equal(plans.didExecute(), true);
	assert.equal(plans.controlActive, false);
});
