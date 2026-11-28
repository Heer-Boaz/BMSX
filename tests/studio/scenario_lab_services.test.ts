import { nativeHeapReference } from '../helpers/native_heap/reference';
import { createReferenceTable } from '../helpers/cpu_heap_reference';
import { TEST_CARTRIDGE_CONTEXT_IDS } from '../helpers/runtime_sources';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	ScenarioTestCollection,
	scenarioTestId,
} from '../../ide/testing/scenario/test_collection';
import {
	SCENARIO_RESULT_ACTIONEFFECT_FACT_RETAIN_COUNT,
	SCENARIO_RESULT_CAPTURE_RETAIN_COUNT,
	SCENARIO_RESULT_FSM_TRANSITION_RETAIN_COUNT,
	SCENARIO_RESULT_LOG_RETAIN_COUNT,
	SCENARIO_RUN_RETAIN_COUNT,
	ScenarioResultService,
} from '../../ide/testing/scenario/result_service';
import { ActionEffectObservation } from '../../ide/testing/observations/actioneffect';
import { FsmTransitionObservation } from '../../ide/testing/observations/fsm_transition';
import { scenarioTestAssetId } from '../../toolchain/ts/rompack/scenario_test';
import { registerLuaSourceRecord } from '../../ide/runtime/source_registry';
import {
	createScenarioTestSourceRecord,
	createScenarioTestSourceState,
} from '../helpers/scenario_sources';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import {
	createTestSystemCpu,
	linkRawTestSystemBlua32,
} from '../helpers/blua32';
import { valueBool, valueInteger, valueString, valueTable } from '../../machine/ts/machine/cpu/value';

const EMPTY_CODE = new Uint8Array(INSTRUCTION_BYTES);
writeInstruction(EMPTY_CODE, 0, OpCode.RET, 0, 0, 0, 0);
const EMPTY_IMAGE = linkRawTestSystemBlua32({
	text: EMPTY_CODE,
	functions: [{ firstWord: 0, wordCount: 1 }],
});

test('test collection retains source-derived modules and named case identities', () => {
	const firstPath = 'tests/carts/nemesis_s/a_assert.lua';
	const secondPath = 'tests/carts/nemesis_s/b_assert.lua';
	const records = [
		createScenarioTestSourceRecord(secondPath, 20),
		createScenarioTestSourceRecord(firstPath, 10),
	];
	const sources = createScenarioTestSourceState(records);
	const collection = new ScenarioTestCollection(sources.catalog);

	assert.equal(collection.roots.length, 1);
	const root = collection.roots[0];
	assert.equal(root.id, `scenario-root:${TEST_CARTRIDGE_CONTEXT_IDS[0]}`);
	assert.equal(root.label, 'nemesis_s');
	assert.equal(root.testCount, 2);
	assert.equal(root.children.length, 2);

	registerLuaSourceRecord(
		sources.catalog.getContext(TEST_CARTRIDGE_CONTEXT_IDS[0]).luaSources,
		createScenarioTestSourceRecord('tests/carts/nemesis_s/later_assert.lua', 30),
	);
	const children = collection.resolveRoot(root.id);
	assert.equal(children.length, 2);
	assert.equal(children[0].resource.path, firstPath);
	assert.equal(children[1].resource.path, secondPath);
	assert.equal(children[0].label, 'a');
	assert.equal(children[1].label, 'b');
	assert.equal(
		children[0].children[0].id,
		scenarioTestId(TEST_CARTRIDGE_CONTEXT_IDS[0], scenarioTestAssetId(firstPath), 'sample'),
	);
	assert.equal(collection.resolveRoot(root.id), children);
	assert.equal(collection.findModuleBySourcePath(TEST_CARTRIDGE_CONTEXT_IDS[0], secondPath), children[1]);
	assert.equal(collection.refresh(), true);
	assert.equal(root.testCount, 3);
	assert.equal(collection.findModuleBySourcePath(TEST_CARTRIDGE_CONTEXT_IDS[0], 'tests/carts/nemesis_s/later_assert.lua').children.length, 1);
	assert.equal(collection.refresh(), false);
});

test('scenario result service retains current-first runs and bounded ordered output', () => {
	const collection = new ScenarioTestCollection(createScenarioTestSourceState([
		createScenarioTestSourceRecord('tests/carts/nemesis_s/a_assert.lua', 10),
	]).catalog);
	const item = collection.resolveNode(collection.roots[0])[0];
	const service = new ScenarioResultService();
	const firstRun = service.beginRun(item.id, [{ test: item, source: collection.findModuleBySourcePath(item.resource.contextId, item.resource.path).source, sourceRevision: 7 }]);
	const first = service.startItem(firstRun, 0, 100);
	service.markRunning(first);
	for (let index = 0; index < SCENARIO_RESULT_LOG_RETAIN_COUNT + 2; index += 1) {
		service.appendLog(first, index, `log ${index}`);
	}
	for (let index = 0; index < SCENARIO_RESULT_CAPTURE_RETAIN_COUNT + 2; index += 1) {
		service.requestCapture(first, index, `capture ${index}`);
	}
	const trace = service.beginFsmTransitionTrace(first, 'object.machine', 'machine', TEST_CARTRIDGE_CONTEXT_IDS[0]);
	for (let index = 0; index < SCENARIO_RESULT_FSM_TRANSITION_RETAIN_COUNT + 2; index += 1) {
		service.appendFsmTransition(
			trace,
			index + 1,
			index,
			100 + index,
			'machine',
			'machine:/from',
			'machine:/to',
			'committed',
		);
	}
	const actionEffectTrace = service.beginActionEffectTrace(first, 'player.1', 'player', TEST_CARTRIDGE_CONTEXT_IDS[0]);
	for (let index = 0; index < SCENARIO_RESULT_ACTIONEFFECT_FACT_RETAIN_COUNT + 2; index += 1) {
		if ((index & 1) === 0) {
			service.appendActionEffectTrigger(
				actionEffectTrace,
				index + 1,
				index,
				100 + index,
				'fire',
				'accepted',
			);
		} else {
			service.appendActionEffectActivity(
				actionEffectTrace,
				index + 1,
				index,
				100 + index,
				'fire',
				'deactivate',
				0,
			);
		}
	}
	assert.equal(
		service.recordPresentation(first, 41),
		SCENARIO_RESULT_CAPTURE_RETAIN_COUNT,
	);
	assert.equal(service.recordPresentation(first, 42), 0);

	assert.equal(first.logs.length, SCENARIO_RESULT_LOG_RETAIN_COUNT);
	assert.equal(first.logs.at(0).text, 'log 2');
	assert.equal(
		first.logs.at(first.logs.length - 1).text,
		`log ${SCENARIO_RESULT_LOG_RETAIN_COUNT + 1}`,
	);
	assert.equal(first.captures.length, SCENARIO_RESULT_CAPTURE_RETAIN_COUNT);
	assert.equal(first.captures.at(0).requestTick, 2);
	assert.equal(first.captures.at(0).presentedFrame, 41);
	assert.equal(
		first.captures.at(first.captures.length - 1).presentedFrame,
		41,
	);
	assert.equal(trace.executionDomain, 0);
	assert.equal(trace.instanceId, 'object.machine');
	assert.equal(trace.transitions.length, SCENARIO_RESULT_FSM_TRANSITION_RETAIN_COUNT);
	assert.equal(trace.transitions.at(0).producerSequence, 3);
	assert.equal(
		actionEffectTrace.facts.length,
		SCENARIO_RESULT_ACTIONEFFECT_FACT_RETAIN_COUNT,
	);
	assert.equal(actionEffectTrace.facts.at(0).producerSequence, 3);
	assert.equal(
		actionEffectTrace.facts.at(actionEffectTrace.facts.length - 1).kind,
		'deactivate',
	);
	service.complete(first, 200);
	service.completeRun(firstRun);
	assert.equal(service.liveRun, null);
	assert.equal(first.state, 'passed');
	assert.equal(first.endTick, 200);
	assert.equal(firstRun.state, 'passed');
	assert.equal(firstRun.completedCount, 1);
	assert.equal(firstRun.passedCount, 1);

	for (let index = 0; index < SCENARIO_RUN_RETAIN_COUNT; index += 1) {
		const run = service.beginRun(item.id, [{ test: item, source: collection.findModuleBySourcePath(item.resource.contextId, item.resource.path).source, sourceRevision: index }]);
		const result = service.startItem(run, 0, index);
		service.cancel(result, index + 1);
		service.cancelRun(run);
	}
	assert.equal(service.runs.length, SCENARIO_RUN_RETAIN_COUNT);
	assert.equal(
		service.runs[0].items[0].sourceRevision,
		SCENARIO_RUN_RETAIN_COUNT - 1,
	);
	assert.equal(service.runs.includes(firstRun), false);
	assert.equal(service.hasRetainedResult(firstRun.id), false);
	assert.equal(service.hasRetainedResult(first.id), false);
	assert.equal(service.latestRunForScope(item.id), service.runs[0]);
	assert.equal(service.latestResultForTest(item.id), service.runs[0].items[0]);
});

test('recorded results retain the accepted suite bytes, not a later declaration with the same revision', () => {
	const source = "-- captured 🐉\r\nreturn { kind = 'unit', tests = { sample = function() assert(false) end } }\r\n";
	const collection = new ScenarioTestCollection(createScenarioTestSourceState([
		createScenarioTestSourceRecord('suite_assert.lua', 7, source),
	]).catalog);
	const module = collection.roots[0].children[0], item = module.children[0];
	const results = new ScenarioResultService();
	const run = results.beginRun(module.id, [{ test: item, source, sourceRevision: 7 }]);
	const result = results.startItem(run, 0, 0);
	results.fail(result, 1, { message: 'assertion failed', phase: 'body' }, null);
	results.completeRun(run);
	collection.updateSource(module, source.replace('false', 'true'), 7);
	assert.equal(result.source, source);
	assert.equal(result.test, item);
	assert.notEqual(result.test, module.children[0]);
	assert.equal(result.state, 'failed');
	assert.equal(result.sourceRevision, module.sourceTimestamp, 'revision numbers alone do not certify source correspondence');
});

test('scenario result service retains aggregate failure and cancellation item states', () => {
	const collection = new ScenarioTestCollection(createScenarioTestSourceState([
		createScenarioTestSourceRecord('tests/carts/nemesis_s/a_assert.lua', 10),
		createScenarioTestSourceRecord('tests/carts/nemesis_s/b_assert.lua', 20),
		createScenarioTestSourceRecord('tests/carts/nemesis_s/c_assert.lua', 30),
	]).catalog);
	const root = collection.roots[0];
	const tests = collection.resolveNode(root);
	const service = new ScenarioResultService();
	const run = service.beginRun(root.id, tests.map((item, index) => ({
		test: item,
		source: collection.findModuleBySourcePath(item.resource.contextId, item.resource.path).source,
		sourceRevision: index + 1,
	})));
	const failed = service.startItem(run, 0, 0);
	service.fail(failed, 4, {
		message: 'first failed',
		location: { resource: failed.test.resource, line: 2, column: 1 },
	}, null);
	assert.equal(service.liveRun, run);
	assert.equal(service.activeResult, null);
	const passed = service.startItem(run, 1, 0);
	service.complete(passed, 5);
	const last = service.startItem(run, 2, 0);
	service.complete(last, 6);
	service.completeRun(run);
	assert.equal(run.state, 'failed');
	assert.equal(run.completedCount, 3);
	assert.equal(run.passedCount, 2);
	assert.equal(run.failedCount, 1);

	const cancelled = service.beginRun(root.id, tests.map(item => ({
		test: item,
		source: collection.findModuleBySourcePath(item.resource.contextId, item.resource.path).source,
		sourceRevision: 1,
	})));
	const active = service.startItem(cancelled, 0, 0);
	service.cancel(active, 2);
	service.cancelRun(cancelled);
	assert.deepEqual(cancelled.items.map(item => item.state), [
		'cancelled',
		'skipped',
		'skipped',
	]);
	assert.equal(cancelled.completedCount, 3);
	assert.equal(cancelled.cancelledCount, 1);
	assert.equal(cancelled.skippedCount, 2);
});

test('scenario FSM observation consumes the fixed guest channel and fails on overflow', () => {
	const cpu = createTestSystemCpu(EMPTY_IMAGE).cpu;
	const stringPool = nativeHeapReference(cpu).stringPool;
	const records = createReferenceTable(cpu, 2, 0);
	for (let index = 1; index <= 2; index += 1) {
		const record = createReferenceTable(cpu, 6, 0);
		nativeHeapReference(cpu).gc.tables.setInteger(record, 1, valueInteger(index));
		nativeHeapReference(cpu).gc.tables.setInteger(record, 2, valueInteger(100 + index));
		nativeHeapReference(cpu).gc.tables.setInteger(record, 3, valueString(stringPool.intern('machine:/lane')));
		nativeHeapReference(cpu).gc.tables.setInteger(record, 4, valueString(stringPool.intern(`machine:/from_${index}`)));
		nativeHeapReference(cpu).gc.tables.setInteger(record, 5, valueString(stringPool.intern(`machine:/to_${index}`)));
		nativeHeapReference(cpu).gc.tables.setInteger(record, 6, valueBool(index === 2));
		nativeHeapReference(cpu).gc.tables.setInteger(records, index, valueTable(record));
	}
	const channel = createReferenceTable(cpu, 5, 0);
	nativeHeapReference(cpu).gc.tables.setInteger(channel, 1, valueString(stringPool.intern('object.machine')));
	nativeHeapReference(cpu).gc.tables.setInteger(channel, 2, valueString(stringPool.intern('machine')));
	nativeHeapReference(cpu).gc.tables.setInteger(channel, 3, valueInteger(2));
	nativeHeapReference(cpu).gc.tables.setInteger(channel, 4, valueInteger(2));
	nativeHeapReference(cpu).gc.tables.setInteger(channel, 5, valueTable(records));

	const collection = new ScenarioTestCollection(createScenarioTestSourceState([
		createScenarioTestSourceRecord('tests/carts/nemesis_s/a_assert.lua', 10),
	]).catalog);
	const service = new ScenarioResultService();
	const item = collection.resolveNode(collection.roots[0])[0];
	const run = service.beginRun(item.id, [{ test: item, source: collection.findModuleBySourcePath(item.resource.contextId, item.resource.path).source, sourceRevision: 1 }]);
	const result = service.startItem(run, 0, 10);
	const observation = new FsmTransitionObservation(channel, stringPool, nativeHeapReference(cpu).gc.tables, (...record) => service.appendFsmTransition(trace, ...record));
	const trace = service.beginFsmTransitionTrace(result, observation.instanceId, observation.machineId, TEST_CARTRIDGE_CONTEXT_IDS[0]);
	observation.drain(20);

	assert.equal(trace.instanceId, 'object.machine');
	assert.equal(trace.machineId, 'machine');
	assert.deepEqual([
		trace.transitions.at(0).producerSequence,
		trace.transitions.at(0).producerTimeMillisecondsWord,
		trace.transitions.at(0).observedTick,
		trace.transitions.at(0).fromDefId,
		trace.transitions.at(0).toDefId,
		trace.transitions.at(0).outcome,
	], [1, 101, 20, 'machine:/from_1', 'machine:/to_1', 'rejected']);
	assert.equal(trace.transitions.at(1).outcome, 'committed');
	nativeHeapReference(cpu).gc.tables.setInteger(channel, 4, valueInteger(5));
	assert.throws(() => observation.drain(21), /overflowed its 2-record buffer/);
});

test('scenario ActionEffect observation consumes ordered producer facts and fails on overflow', () => {
	const cpu = createTestSystemCpu(EMPTY_IMAGE).cpu;
	const stringPool = nativeHeapReference(cpu).stringPool;
	const records = createReferenceTable(cpu, 2, 0);
	const activation = createReferenceTable(cpu, 5, 0);
	nativeHeapReference(cpu).gc.tables.setInteger(activation, 1, valueInteger(1));
	nativeHeapReference(cpu).gc.tables.setInteger(activation, 2, valueInteger(301));
	nativeHeapReference(cpu).gc.tables.setInteger(activation, 3, valueString(stringPool.intern('activate')));
	nativeHeapReference(cpu).gc.tables.setInteger(activation, 4, valueString(stringPool.intern('fire')));
	nativeHeapReference(cpu).gc.tables.setInteger(activation, 5, valueInteger(1));
	nativeHeapReference(cpu).gc.tables.setInteger(records, 1, valueTable(activation));
	const rejection = createReferenceTable(cpu, 5, 0);
	nativeHeapReference(cpu).gc.tables.setInteger(rejection, 1, valueInteger(2));
	nativeHeapReference(cpu).gc.tables.setInteger(rejection, 2, valueInteger(302));
	nativeHeapReference(cpu).gc.tables.setInteger(rejection, 3, valueString(stringPool.intern('trigger')));
	nativeHeapReference(cpu).gc.tables.setInteger(rejection, 4, valueString(stringPool.intern('fire')));
	nativeHeapReference(cpu).gc.tables.setInteger(rejection, 5, valueString(stringPool.intern('custom_gate')));
	nativeHeapReference(cpu).gc.tables.setInteger(records, 2, valueTable(rejection));
	const channel = createReferenceTable(cpu, 5, 0);
	nativeHeapReference(cpu).gc.tables.setInteger(channel, 1, valueString(stringPool.intern('player.1')));
	nativeHeapReference(cpu).gc.tables.setInteger(channel, 2, valueString(stringPool.intern('player')));
	nativeHeapReference(cpu).gc.tables.setInteger(channel, 3, valueInteger(2));
	nativeHeapReference(cpu).gc.tables.setInteger(channel, 4, valueInteger(2));
	nativeHeapReference(cpu).gc.tables.setInteger(channel, 5, valueTable(records));

	const collection = new ScenarioTestCollection(createScenarioTestSourceState([
		createScenarioTestSourceRecord('tests/carts/nemesis_s/a_assert.lua', 10),
	]).catalog);
	const service = new ScenarioResultService();
	const item = collection.resolveNode(collection.roots[0])[0];
	const run = service.beginRun(item.id, [{ test: item, source: collection.findModuleBySourcePath(item.resource.contextId, item.resource.path).source, sourceRevision: 1 }]);
	const result = service.startItem(run, 0, 10);
	const observation = new ActionEffectObservation(channel, stringPool, nativeHeapReference(cpu).gc.tables, {
		trigger: (...record) => service.appendActionEffectTrigger(trace, ...record),
		activity: (...record) => service.appendActionEffectActivity(trace, ...record),
	});
	const trace = service.beginActionEffectTrace(result, observation.ownerId, observation.definitionId, TEST_CARTRIDGE_CONTEXT_IDS[0]);
	observation.drain(20);

	assert.equal(trace.ownerId, 'player.1');
	assert.equal(trace.ownerDefinitionId, 'player');
	assert.deepEqual(trace.facts.at(0), {
		id: 'scenario-actioneffect-fact:1',
		producerSequence: 1,
		producerTimeMillisecondsWord: 301,
		observedTick: 20,
		effectId: 'fire',
		kind: 'activate',
		activeCount: 1,
	});
	assert.deepEqual(trace.facts.at(1), {
		id: 'scenario-actioneffect-fact:2',
		producerSequence: 2,
		producerTimeMillisecondsWord: 302,
		observedTick: 20,
		effectId: 'fire',
		kind: 'trigger',
		outcome: 'custom_gate',
	});
	nativeHeapReference(cpu).gc.tables.setInteger(channel, 4, valueInteger(5));
	assert.throws(() => observation.drain(21), /overflowed its 2-record buffer/);
});

test('scenario failure retains authored fault navigation', () => {
	const collection = new ScenarioTestCollection(createScenarioTestSourceState([
		createScenarioTestSourceRecord('tests/carts/nemesis_s/a_assert.lua', 10),
	]).catalog);
	const item = collection.resolveNode(collection.roots[0])[0];
	const service = new ScenarioResultService();
	const run = service.beginRun(item.id, [{ test: item, source: collection.findModuleBySourcePath(item.resource.contextId, item.resource.path).source, sourceRevision: 10 }]);
	const result = service.startItem(run, 0, 1);
	const fault = {
		message: 'assertion failed',
		resource: item.resource,
		line: 12,
		column: 4,
		details: { luaStack: [], sources: new Map() },
	};
	service.fail(result, 9, {
		message: fault.message,
		location: {
			resource: fault.resource,
			line: fault.line,
			column: fault.column,
		},
	}, fault);

	assert.equal(result.state, 'failed');
	assert.deepEqual(result.failures[0].location, {
		resource: item.resource,
		line: 12,
		column: 4,
	});
	assert.equal(result.fault, fault);
});

test('test discovery retains named membership while replacing source snapshots and retires removed or invalid cases', () => {
	const source = "return {kind='unit',tests={first=function() end,second=function() end}}";
	const collection = new ScenarioTestCollection(createScenarioTestSourceState([
		createScenarioTestSourceRecord('tests/membership_assert.lua', 0, source),
	]).catalog);
	const module = collection.roots[0].children[0], first = module.children[0], second = module.children[1];
	collection.updateSource(module, `-- source shift\n${source}`, 1);
	assert.notEqual(module.children[0], first); assert.equal(module.children[0].membership, first.membership);
	assert.notEqual(module.children[0].range.start.line, first.range.start.line);
	assert.equal(first.sourceTimestamp, 0, 'retained result snapshots keep their accepted source metadata');
	collection.updateSource(module, "return {kind='unit',tests={second=function() end}}", 2);
	assert.equal(collection.getNode(first.id), undefined); assert.equal(module.children[0].membership, second.membership);
	collection.updateSource(module, source, 3);
	assert.equal(module.children[0].id, first.id); assert.notEqual(module.children[0].membership, first.membership);
	assert.equal(module.children[1].membership, second.membership);
	const restored = module.children[0];
	collection.updateSource(module, '(', 4); assert.equal(collection.getNode(first.id), undefined);
	collection.updateSource(module, source, 5); assert.notEqual(module.children[0].membership, restored.membership);
});
