import { runCpuWithinBudget } from '../helpers/cpu_execution';
import { TEST_SYSTEM_CONTEXT_ID } from '../helpers/runtime_sources';
import { captureInstalledLuaSources } from '../../ide/runtime/source_registry';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createRuntimeDebuggerState, resumeRuntimeDebugger, RuntimeDebuggerResumeMode, type RuntimeDebuggerState } from '../../ide/runtime/debugger_state';
import {
	registerLuaSourceRecord,
	type LuaSourceRegistry,
} from '../../ide/runtime/source_registry';
import { createBlua32SystemSourceImage } from '../../ide/runtime/sources';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { blua32SourceRangeAtPc } from '../../toolchain/ts/rompack/blua32_symbols';
import { writeTestBlua32Rom, type TestBlua32Image } from '../helpers/blua32';
import { linkManagedTestSystem } from '../helpers/managed_system';
import {
	createTestRuntime,
	createTestSystemImageRuntimeSourceState,
} from '../helpers/runtime_sources';

const DEBUG_SOURCE_PATH = 'debug_step.lua';
const DEBUG_MODULE_PATH = 'debug_step';
const DEBUG_RUN_CYCLE_BUDGET = 100_000;

type DebuggerHarness = {
	image: Pick<TestBlua32Image, 'image' | 'symbols' | 'biosImports' | 'romBytes'>;
	runtime: Runtime;
	state: RuntimeDebuggerState;
};

function createDebuggerHarness(source: string, optLevel: 0 | 3,
	image?: DebuggerHarness['image']): DebuggerHarness {
	if (!image) {
		source = 'module<entry> ' + source;
		const linked = linkManagedTestSystem(source, optLevel, [], [], DEBUG_MODULE_PATH);
		image = { image: linked.layout, symbols: linked.symbols, biosImports: linked.biosImports, romBytes: writeTestBlua32Rom(linked) };
	}
	const runtime = createTestRuntime(image.romBytes);
	runtime.boot();
	const registry: LuaSourceRegistry = {
		records: [],
		path2lua: {},
		module2lua: {},
		entrySourcePath: DEBUG_SOURCE_PATH,
		projectRootPath: '',
		can_boot_from_source: true,
		revision: 0,
	};
	registerLuaSourceRecord(registry, {
		resid: DEBUG_SOURCE_PATH,
		type: 'lua',
		src: source,
		base_src: source,
		source_path: DEBUG_SOURCE_PATH,
		normalized_source_path: DEBUG_SOURCE_PATH,
		module_path: DEBUG_MODULE_PATH,
		update_timestamp: 0,
		base_update_timestamp: 0,
		generated: false,
		sourceKind: 'project', program_module: true,
	});
	const sources = createTestSystemImageRuntimeSourceState(image.romBytes, registry);
	sources.currentBlua32Media = {
		system: createBlua32SystemSourceImage(image.image, image.symbols, image.biosImports, captureInstalledLuaSources(registry, image.symbols!.metadata.compiledModulePaths), TEST_SYSTEM_CONTEXT_ID),
		cartridgeSlots: [null, null],
	};
	return {
		image,
		runtime,
		state: createRuntimeDebuggerState(runtime, sources),
	};
}

test('physical source-stop transitions notify presentation without coupling guest calls to authoring state', () => {
	const { runtime, state } = createDebuggerHarness('local n = 3\nn = n + 1\nreturn n', 0);
	state.breakpoints.set({ contextId: TEST_SYSTEM_CONTEXT_ID, path: DEBUG_SOURCE_PATH }, [2]);
	const stops: (typeof state.source.stop)[] = [], unbind = state.source.onDidChangeStop(stop => stops.push(stop));
	runtime.machine.cpu.reset();
	assert.equal(runCpuWithinBudget(runtime.machine.cpu, 1_000_000), RunResult.ExecutionStopped);
	const retained = state.source.stop!;
	assert.deepEqual(stops, [retained]);
	state.source.install(state.sources.currentBlua32Media, state.breakpoints.bindings.pcs);
	assert.equal(stops.length, 1);
	state.source.install({ ...state.sources.currentBlua32Media }, state.breakpoints.bindings.pcs);
	assert.deepEqual(stops, [retained, undefined]);
	unbind();
	state.source.reset();
	assert.equal(stops.length, 2);
});

function stoppedSourceLine(harness: DebuggerHarness): number {
	const result = runCpuWithinBudget(harness.runtime.machine.cpu, 1_000_000);
	assert.equal(result, RunResult.ExecutionStopped);
	assert.equal(harness.state.source.stop !== undefined, true);
	return blua32SourceRangeAtPc(
		harness.image.symbols,
		harness.image.image.header.textAddress,
		harness.state.source.stop!.pc,
	)!.start.line;
}

function startAtBreakpoint(harness: DebuggerHarness, line: number): void {
	harness.state.breakpoints.set({ contextId: TEST_SYSTEM_CONTEXT_ID, path: DEBUG_SOURCE_PATH }, [line]);
	harness.runtime.machine.cpu.reset();
}

function resumeAndStop(
	harness: DebuggerHarness,
	mode: RuntimeDebuggerResumeMode,
): number {
	resumeRuntimeDebugger(harness.state, mode);
	return stoppedSourceLine(harness);
}

test('runtime breakpoint state is owned by each IDE session', () => {
	const first = createDebuggerHarness('return 1', 0).state;
	const second = createDebuggerHarness('return 1', 0).state;
	first.breakpoints.set({ contextId: TEST_SYSTEM_CONTEXT_ID, path: DEBUG_SOURCE_PATH }, [1]);
	assert.deepEqual(first.breakpoints.get({ contextId: TEST_SYSTEM_CONTEXT_ID, path: DEBUG_SOURCE_PATH }), new Set([1]));
	assert.deepEqual(second.breakpoints.serialize(), []);
});

test('statement stepping follows physical Lua call frames', () => {
	const source = [
		'bss output: word[5]',
		'local function child(value)',
		'\toutput[1] = value',
		'\toutput[2] = value + 1',
		'\treturn output[2]',
		'end',
		'local function parent(value)',
		'\toutput[3] = value',
		'\tlocal result = child(value)',
		'\toutput[4] = result',
		'\treturn result',
		'end',
		'return parent(41)',
	].join('\n');
	const harness = createDebuggerHarness(source, 0);
	startAtBreakpoint(harness, 8);

	assert.equal(stoppedSourceLine(harness), 8);
	assert.equal(
		resumeAndStop(harness, RuntimeDebuggerResumeMode.StepOver),
		9,
	);
	assert.equal(
		resumeAndStop(harness, RuntimeDebuggerResumeMode.StepInto),
		3,
	);
	assert.equal(
		resumeAndStop(harness, RuntimeDebuggerResumeMode.StepOut),
		10,
	);
});

test('statement stepping follows optimized inline call frames', () => {
	const source = [
		'bss output: word[5]',
		'local child<const> = function(value)',
		'\toutput[1] = value',
		'\toutput[2] = value + 1',
		'\treturn output[2]',
		'end',
		'local parent<const> = function(value)',
		'\toutput[3] = value',
		'\tlocal result = child(value)',
		'\toutput[4] = result',
		'\treturn result',
		'end',
		'local answer = parent(41)',
		'return answer',
	].join('\n');
	const stepOverHarness = createDebuggerHarness(source, 3);
	startAtBreakpoint(stepOverHarness, 8);

	assert.equal(stoppedSourceLine(stepOverHarness), 8);
	const parentDepth = stepOverHarness.state.source.stop!.inlineDepth;
	assert.ok(parentDepth > 0);
	assert.equal(
		resumeAndStop(stepOverHarness, RuntimeDebuggerResumeMode.StepOver),
		10,
	);
	assert.equal(stepOverHarness.state.source.stop!.inlineDepth, parentDepth);

	const stepIntoHarness = createDebuggerHarness(source, 3);
	startAtBreakpoint(stepIntoHarness, 8);
	assert.equal(stoppedSourceLine(stepIntoHarness), 8);
	assert.equal(
		resumeAndStop(stepIntoHarness, RuntimeDebuggerResumeMode.StepInto),
		3,
	);
	assert.equal(stepIntoHarness.state.source.stop!.inlineDepth, parentDepth + 1);
	assert.equal(
		resumeAndStop(stepIntoHarness, RuntimeDebuggerResumeMode.StepOut),
		10,
	);
	assert.equal(stepIntoHarness.state.source.stop!.inlineDepth, parentDepth);
});
