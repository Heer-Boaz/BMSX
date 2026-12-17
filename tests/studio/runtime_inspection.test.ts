import { valueTag, ValueTag, valuePayload } from '../../machine/ts/spec/blua32/value';
import { numberToHost, valueInteger, valueNil } from '../../machine/ts/machine/cpu/values/value';
import { TEST_SYSTEM_CONTEXT_ID, createTestRuntime, createTestSystemImageRuntimeSourceState } from '../helpers/runtime_sources';
import { buildResourceLuaSemanticFixtureFile, createResourceModuleProjectFixture } from '../helpers/lua_semantic_project';
import { captureInstalledLuaSources, registerLuaSourceRecord, type LuaSourceRecord, type LuaSourceRegistry } from '../../ide/runtime/source_registry';
import { SUPERVISOR_FAULT_MODULE, runToSupervisorFault } from '../helpers/supervisor_fault';
import { readRuntimeStackFrames, buildLuaStackFrames } from '../../ide/runtime/stack_trace';
import { readActorMethods } from '../../ide/workbench/contrib/actor_lab/methods';
import { ActorTimelineTransport } from '../../ide/workbench/contrib/actor_lab/timeline';
import type { ActorNode } from '../../ide/workbench/contrib/actor_lab/runtime';
import type { RuntimeGuestCall } from '../../ide/runtime/guest_call';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LuaLexer } from '../../toolchain/ts/lua/syntax/lexer';
import { LuaParser } from '../../toolchain/ts/lua/syntax/parser';
import { RunResult } from '../../machine/ts/machine/cpu/run_result';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { blua32SlotLiveAtPc } from '../../toolchain/ts/rompack/blua32_symbols';
import { blua32FunctionIndexAtAddress } from '../../toolchain/ts/rompack/blua32_image';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { createRuntimeFaultState, recordSupervisorFault } from '../../ide/runtime/fault_state';
import { linkTestSystemBlua32 } from '../helpers/blua32';
import {
	SYSTEM_RESOURCE_DOMAIN,
	resourceIdentityKey,
} from '../../ide/common/resource';
import { readRuntimeLuaValue } from '../../ide/runtime/lua_inspection';
import { buildLuaSemanticWorkspaceSnapshot } from '../../toolchain/ts/lua/semantic/model';
import { SuspendedGuestSession } from '../../ide/runtime/suspended_guest';
import {
	createBlua32SystemSourceImage,
} from '../../ide/runtime/sources';
import { runGuestToHalt } from '../helpers/cpu_test_harness';

const intellisenseEngineModulePromise = import('../../ide/editor/contrib/intellisense/engine');

const runtimeResource = { contextId: TEST_SYSTEM_CONTEXT_ID, path: 'cart.lua' } as const;

function parseLuaChunk(source: string, path: string) {
	const lexer = new LuaLexer(source, path);
	const tokens = lexer.scanTokens();
	const parser = new LuaParser(tokens, path, source);
	return parser.parseChunk();
}

function createIntellisenseRuntime(source: string, optLevel: 0 | 3 = 0, modules: Record<string, string> = {}) {
	const sourcePath = 'cart.lua';
	const modulePath = 'cart';
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source, modulePath), Object.entries(modules).map(([path, text]) => ({
		path, source: text, chunk: parseLuaChunk(text, path),
	})), {
		entrySource: source,
		optLevel,
		programDomain: 'system',
	});
	const image = linkTestSystemBlua32(compiled);
	const runtime = createTestRuntime(image.romBytes);
	const record: LuaSourceRecord = {
		resid: sourcePath,
		type: 'lua',
		src: source,
		base_src: source,
		source_path: sourcePath,
		normalized_source_path: sourcePath,
		module_path: modulePath,
		update_timestamp: 0,
		base_update_timestamp: 0,
		generated: false,
		sourceKind: 'project', program_module: true,
	};
	const systemLuaSources: LuaSourceRegistry = {
		records: [],
		path2lua: {},
		module2lua: {},
		entrySourcePath: sourcePath,
		projectRootPath: '',
		can_boot_from_source: true,
		revision: 0,
	};
	registerLuaSourceRecord(systemLuaSources, record);
	for (const [path, text] of Object.entries(modules)) registerLuaSourceRecord(systemLuaSources, {
		...record, src: text, base_src: text, resid: `${path}.lua`, source_path: `${path}.lua`, normalized_source_path: `${path}.lua`, module_path: path,
	});
	const sources = createTestSystemImageRuntimeSourceState(image.romBytes, systemLuaSources);
	sources.currentBlua32Media = {
		system: createBlua32SystemSourceImage(image.image, image.symbols, image.biosImports, captureInstalledLuaSources(systemLuaSources, image.symbols!.metadata.compiledModulePaths), TEST_SYSTEM_CONTEXT_ID),
		cartridge: null,
	};
	const bridge = { sources, suspendedGuest: new SuspendedGuestSession(runtime) };

	return {
		bridge,
		image,
		runtime,
		sourcePath,
		analysis: buildLuaSemanticWorkspaceSnapshot(...createResourceModuleProjectFixture([buildResourceLuaSemanticFixtureFile(source, runtimeResource),
			...Object.entries(modules).map(([path, text]) => buildResourceLuaSemanticFixtureFile(text, { contextId: TEST_SYSTEM_CONTEXT_ID, path: `${path}.lua` }))], [])).getFileData(resourceIdentityKey(runtimeResource))!,
	};
}

test('live timeline transport coalesces requests, reads guest results and revokes expired requests', () => {
	const { runtime, bridge } = createIntellisenseRuntime(`
target = { position_ms = 0, program = { duration_ms = 1000 } }
component = {}
function component:scrub_time(key, time)
	target.position_ms = time
	target.sample = time * 2
	return target
end
`);
	const cpu = runtime.machine.cpu, guest = bridge.suspendedGuest;
	cpu.reset(); cpu.run(100_000);
	const target = guest.global('target'), component = guest.global('component');
	const node: ActorNode = { kind: 'timeline', hashId: valuePayload(target), keyIdentity: guest.identity(valueNil()), label: 'test', name: 'test', prefix: '', children: [],
		value: target, receiver: component, component, key: valueNil(), active: false, stateKeys: [] };
	const transport = new ActorTimelineTransport();
	let call: RuntimeGuestCall | undefined, observer: ((completed: boolean) => void) | undefined;
	const applied: number[] = [];
	let checkpointPending = false;
	const update = () => {
		transport.refresh(node, false, guest, true, call === undefined);
		transport.executePending(node, !checkpointPending && call === undefined, (selected, time, program, current, finished) => {
			assert.equal(call, undefined, 'one admitted evaluation, not an input queue');
			assert.equal(current(), true); assert.equal(program, valuePayload(guest.readStringMember(target, 'program')));
			call = { domain: -1, closure: guest.readStringMember(selected.receiver, 'scrub_time'),
				args: () => [component, selected.key, valueInteger(time)] };
			observer = finished;
		});
	};
	const complete = (success: boolean) => {
		if (success) {
			const args = call!.args(); applied.push(numberToHost(args[2]));
			guest.invalidate(); cpu.beginCompletionCall(call!.closure, args);
			cpu.run(100_000);
		}
		call = undefined; observer!(success);
	};
	update(); transport.request(100); update();
	transport.request(200); update(); transport.request(300); update();
	complete(true); checkpointPending = true; update();
	assert.equal(transport.slider.enabled, true, 'background checkpoint must not cancel focus or the drag');
	assert.equal(call, undefined, 'execution still waits for the checkpoint');
	checkpointPending = false; update(); complete(true); update();
	assert.deepEqual(applied, [100, 300]);
	assert.equal(transport.slider.value, 300);
	assert.equal(guest.readStringMember(target, 'sample'), valueInteger(600));
	transport.request(400); update(); transport.request(500); complete(false); update();
	assert.equal(call, undefined, 'fault/discard must not continue a queued scrub');
	transport.request(600); update();
	const expired = observer!;
	transport.clear(); call = undefined; update(); transport.request(700); update();
	expired(false); complete(true); update();
	assert.equal(transport.slider.value, 700, 'an expired call cannot clear a newer target session');
	assert.equal(guest.readStringMember(target, 'sample'), valueInteger(1400));
	let queued: () => boolean;
	transport.request(800);
	transport.executePending(node, true, (_node, _time, _program, current) => { queued = current; });
	transport.clear();
	assert.equal(queued!(), false, 'replacement before CPU admission revokes the queued evaluation');
});

function runtimeWithPausedCpuLocal(source: string) {
	const harness = createIntellisenseRuntime(source);
	const cpu = harness.runtime.machine.cpu;
	cpu.reset();
	runGuestToHalt(cpu, 10_000);
	return {
		...harness,
		fault: createRuntimeFaultState(),
	};
}

test('intellisense live locals resolve editor source paths against CPU module paths', async () => {
	const source = [
		'local counter = 42',
		'halt_until_irq',
		'return counter',
	].join('\n');
	const { bridge, fault, runtime, analysis } = runtimeWithPausedCpuLocal(source);
	const counterColumn = source.indexOf('counter') + 1;

	const resolved = readRuntimeLuaValue(
		runtime,
		bridge.sources,
		fault,
		bridge.suspendedGuest,
		analysis,
		runtimeResource, SYSTEM_RESOURCE_DOMAIN,
		['counter'],
		1,
		counterColumn,
	);
	assert.ok(resolved);
	assert.equal(resolved.kind, 'value');
	if (resolved.kind !== 'value') {
		return;
	}
	assert.equal(resolved.value, valueInteger(42));
});

test('inline debugger exposes virtual frames and physical caller locals', async () => {
	const source = [
		'local inspect<const> = function(value)',
		'\tlocal copy<const> = value + 1',
		'\treturn copy',
		'end',
		'local run<const> = function(seed, ...)',
		'\tlocal caller_value = seed',
		'\tlocal result = inspect(caller_value)',
		'\treturn result + seed',
		'end',
		'return run(41)',
	].join('\n');
	const { bridge, image, runtime, analysis } = createIntellisenseRuntime(source, 3);
	const runFunctionIndex = image.symbols.metadata.functionIds.findIndex(id => id.endsWith('/local:run'));
	const runPoints = image.symbols.metadata.statementPointsByFunction[runFunctionIndex];
	const inlinePoint = runPoints.find(point => point.inlineCallSites.length === 1)!;
	const stopPc = image.image.functions[runFunctionIndex].address
		+ inlinePoint.wordOffset * INSTRUCTION_BYTES;
	runtime.machine.cpu.setExecutionHook(
		(_executionDomainId, pc) => pc === stopPc,
		SYSTEM_EXECUTION_DOMAIN_MASK,
		0,
	);
	runtime.machine.cpu.reset();
	assert.equal(runtime.machine.cpu.run(10_000), RunResult.ExecutionStopped);
	const fault = createRuntimeFaultState();
	const stack = buildLuaStackFrames(readRuntimeStackFrames(runtime.machine.cpu, bridge.sources)).frames;
	assert.equal(stack[0].functionName, 'inspect');
	assert.equal(stack[0].kind, 'source');
	assert.equal(stack[0].line, 2);
	assert.equal(stack[1].functionName, 'run');
	assert.equal(stack[1].kind, 'source');
	assert.equal(stack[1].line, 7);

	const callerLine = source.split('\n')[7];
	const resolved = readRuntimeLuaValue(
		runtime,
		bridge.sources,
		fault,
		bridge.suspendedGuest,
		analysis,
		runtimeResource, SYSTEM_RESOURCE_DOMAIN,
		['seed'],
		8,
		callerLine.indexOf('seed') + 1,
	);
	assert.ok(resolved);
	assert.equal(resolved.kind, 'value');
	if (resolved.kind === 'value') {
		assert.equal(resolved.value, valueInteger(41));
	}
});

for (const optLevel of [3] as const) {

	test(`actor method choices follow Lua shadowing without evaluating guest code at O${optLevel}`, () => {
		const source = `require('test_boot')
ancestor = {}
function ancestor:inherited(value) self.value = self.value + value; return self.value end
function ancestor:overridden() return 1 end
function ancestor:masked() return 2 end
local derived = setmetatable({}, { __index = ancestor })
function derived:overridden() return 3 end
subject = setmetatable({ value = 10, masked = false, native = setmetatable }, { __index = derived })
function subject:own() return self.value end
index_calls = 0
dynamic = setmetatable({}, { __index = function() index_calls = index_calls + 1; return ancestor.inherited end })
halt_until_irq`;
		const { runtime, bridge } = createIntellisenseRuntime(source, optLevel, { test_boot: 'setmetatable = __bmsx_setmetatable' });
		const cpu = runtime.machine.cpu, guest = bridge.suspendedGuest;
		cpu.reset();
		runGuestToHalt(cpu, 100000);
		const subject = guest.global('subject');
		const bytes = cpu.luaHeap.usedBytes(), depth = cpu.getFrameDepth(), pc = cpu.readFramePc(depth - 1);
		const methods = readActorMethods(bridge.sources, guest, subject);
		assert.deepEqual(methods.map(method => method.name), ['inherited', 'overridden', 'own']);
		assert.equal(methods[1].source!.resource.path, 'cart.lua'); assert.equal(methods[1].source!.range.start.line, 7);
		assert.deepEqual(readActorMethods(bridge.sources, guest, guest.global('dynamic')), []);
		assert.equal(guest.global('index_calls'), valueInteger(0));
		assert.equal(cpu.luaHeap.usedBytes(), bytes);
		assert.equal(cpu.readFramePc(depth - 1), pc);
		cpu.beginCompletionCall(guest.readStringMember(subject, 'inherited'), [subject, valueInteger(5)]);
		assert.equal(cpu.run(1000), RunResult.Returned);
		assert.equal(guest.readStringMember(subject, 'value'), valueInteger(15), 'the receiver is the instance, not its prototype');
	});

	test(`suspended inspection distinguishes a nil member from an unreadable path at O${optLevel}`, () => {
		const source = 'input_value = {}\nlocal target = input_value\nhalt_until_irq\nreturn target.missing.value';
		const { runtime, bridge, analysis } = createIntellisenseRuntime(source, optLevel);
		runtime.machine.cpu.reset();
		runGuestToHalt(runtime.machine.cpu, 10_000);
		const fault = createRuntimeFaultState();
		assert.deepEqual(readRuntimeLuaValue(runtime, bridge.sources, fault, bridge.suspendedGuest,
			analysis, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['target', 'missing'], 4, 8), { kind: 'value', value: valueNil() });
		assert.deepEqual(readRuntimeLuaValue(runtime, bridge.sources, fault, bridge.suspendedGuest,
			analysis, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['target', 'missing', 'value'], 4, 8), { kind: 'unavailable', reason: 'not_a_table' });
	});

	test(`suspended inspection resolves static declarations by installed definition, never globals at O${optLevel}`, t => {
		const source = `bss buffer: word
struct shape
 field: word
end
do
 data buffer: word = 17
 halt_until_irq
 return buffer
end
return buffer`;
		const { runtime, bridge, analysis, image } = createIntellisenseRuntime(source, optLevel);
		runtime.machine.cpu.reset();
		runGuestToHalt(runtime.machine.cpu, 10000);
		const reads = t.mock.method(bridge.suspendedGuest, 'global');
		const fault = createRuntimeFaultState();
		for (const [line, column, address] of [[1, 5, image.image.header.bssAddress], [6, 7, image.image.header.dataAddress], [8, 9, image.image.header.dataAddress]]) {
			assert.deepEqual(readRuntimeLuaValue(runtime, bridge.sources, fault, bridge.suspendedGuest, analysis,
				runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['buffer'], line, column), { kind: 'value', value: valueInteger(address) });
		}
		assert.deepEqual(readRuntimeLuaValue(runtime, bridge.sources, fault, bridge.suspendedGuest, analysis,
			runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['shape'], 2, 8), { kind: 'unavailable', reason: 'not_runtime_value' });
		assert.deepEqual(readRuntimeLuaValue(runtime, bridge.sources, fault, bridge.suspendedGuest, analysis,
			runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['buffer', 'field'], 8, 9), { kind: 'unavailable', reason: 'not_a_table' }, 'an address is not a Lua table');
		assert.equal(reads.mock.callCount(), 0);
	});

	test(`suspended inspection consumes the installed static global publication across modules at O${optLevel}`, t => {
		const source = "require('storage')\nhalt_until_irq\nreturn exported, sizeof(shape)";
		const { runtime, bridge, analysis, image } = createIntellisenseRuntime(source, optLevel,
			{ storage: 'bss exported: word\nstruct shape\n field: word\nend' });
		runtime.machine.cpu.reset();
		runGuestToHalt(runtime.machine.cpu, 10000);
		const reads = t.mock.method(bridge.suspendedGuest, 'global');
		const fault = createRuntimeFaultState();
		assert.deepEqual(readRuntimeLuaValue(runtime, bridge.sources, fault, bridge.suspendedGuest, analysis,
			runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['exported'], 3, 8), { kind: 'value', value: valueInteger(image.image.header.bssAddress) });
		assert.deepEqual(readRuntimeLuaValue(runtime, bridge.sources, fault, bridge.suspendedGuest, analysis,
			runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['shape'], 3, 25), { kind: 'unavailable', reason: 'not_runtime_value' });
		assert.equal(reads.mock.callCount(), 0);
	});

	test(`suspended inspection consumes final word locations from the current instruction at O${optLevel}`, () => {
		const key = 256;
		const source = `input_value = 42\noutput = {[${key}] = 1}\nlocal target = input_value\nlocal data = output\nhalt_until_irq\nreturn data[${key}], target`;
		const { runtime, bridge, analysis, image } = createIntellisenseRuntime(source, optLevel);
		const cpu = runtime.machine.cpu;
		cpu.reset();
		runGuestToHalt(cpu, 10000);
		const frameIndex = cpu.getFrameDepth() - 1;
		const pc = cpu.readFramePc(frameIndex);
		const layout = image.image;
		const functionIndex = blua32FunctionIndexAtAddress(layout, cpu.readFrameFunctionAddress(frameIndex));
		const codeAddress = layout.functions[functionIndex].address;
		const slot = image.symbols.metadata.localSlotsByFunction[functionIndex].find(local => local.name === 'target')!;
		assert.equal(blua32SlotLiveAtPc(slot.liveWordRanges, codeAddress, pc), true);
		for (const range of slot.liveWordRanges) {
			assert.equal(blua32SlotLiveAtPc(slot.liveWordRanges, codeAddress, codeAddress + range.start * INSTRUCTION_BYTES), true);
			assert.equal(blua32SlotLiveAtPc(slot.liveWordRanges, codeAddress, codeAddress + range.end * INSTRUCTION_BYTES), false, 'interval end is exclusive');
		}
		const result = readRuntimeLuaValue(runtime, bridge.sources, createRuntimeFaultState(), bridge.suspendedGuest,
			analysis, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['target'], 6, 8);
		assert.equal(result.kind, 'value');
		if (result.kind === 'value') assert.equal(result.value, valueInteger(42));
	});

	test(`suspended inspection does not invent a location for a folded local at O${optLevel}`, () => {
		const source = 'local value = 11\nhalt_until_irq\nreturn value + 1';
		const { runtime, bridge, analysis } = createIntellisenseRuntime(source, optLevel);
		runtime.machine.cpu.reset();
		runGuestToHalt(runtime.machine.cpu, 10_000);
		const result = readRuntimeLuaValue(runtime, bridge.sources, createRuntimeFaultState(), bridge.suspendedGuest,
			analysis, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['value'], 3, 8);
		assert.deepEqual(result, { kind: 'unavailable', reason: 'not_in_scope' });
	});

	for (const scenario of [
		{
			name: 'dead location', line: 8, expected: { kind: 'unavailable', reason: 'not_in_scope' },
			source: `local function descend(depth)
	local value = depth * 11
	if depth == 0 then
		halt_until_irq
		return 0
	end
	local nested = descend(depth - 1)
	return value + nested
end
return descend(1)`,
		},
		{
			name: 'pending initialization', line: 8, expected: { kind: 'unavailable', reason: 'not_in_scope' },
			source: `local function descend(depth)
	if depth == 0 then
		halt_until_irq
		return 0
	end
	local value = depth * 11
	local nested = descend(depth - 1)
	return value + nested
end
return descend(1)`,
		},
		{
			name: 'inactive block', line: 5, expected: { kind: 'unavailable', reason: 'not_in_scope' },
			source: `local function descend(depth)
	if depth > 0 then
		local value = depth * 11
		local nested = descend(depth - 1)
		return value + nested
	end
	halt_until_irq
	return 0
end
return descend(1)`,
		},
		{
			name: 'live inner location', line: 8, expected: { kind: 'value', value: valueInteger(0) },
			source: `local function descend(depth)
	local value = depth * 11
	if depth == 0 then
		halt_until_irq
		return value
	end
	local nested = descend(depth - 1)
	return value + nested
end
return descend(1)`,
		},
	]) {
		test(`suspended inspection keeps the inner recursive invocation with ${scenario.name} at O${optLevel}`, () => {
			const { runtime, bridge, analysis } = createIntellisenseRuntime(scenario.source, optLevel);
			const cpu = runtime.machine.cpu;
			cpu.reset();
			runGuestToHalt(cpu, 1000);
			const fault = createRuntimeFaultState();
			const column = scenario.source.split('\n')[scenario.line - 1].indexOf('value') + 1;
			assert.deepEqual(readRuntimeLuaValue(runtime, bridge.sources, fault, bridge.suspendedGuest,
				analysis, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['value'], scenario.line, column), scenario.expected);

			const faultSource = "require('supervisor_fault'); " + scenario.source.replace('halt_until_irq', "raise_fault('recursive stop')");
			const faulted = createIntellisenseRuntime(faultSource, optLevel, { [SUPERVISOR_FAULT_MODULE.path]: SUPERVISOR_FAULT_MODULE.source });
			faulted.runtime.machine.cpu.reset();
			runToSupervisorFault(faulted.runtime);
			recordSupervisorFault(fault, faulted.bridge.sources, faulted.runtime, faulted.bridge.suspendedGuest);
			faulted.runtime.machine.cpu.reset();
			assert.deepEqual(readRuntimeLuaValue(faulted.runtime, faulted.bridge.sources, fault, faulted.bridge.suspendedGuest,
				faulted.analysis, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['value'], scenario.line, column),
				scenario.expected.kind === 'value' ? { kind: 'snapshot', value: { kind: 'integer', value: 0 } } : scenario.expected,
				'captured fault frames retain the same invocation after the physical stack is replaced');
		});
	}

	test(`suspended inspection does not replace an inactive local with a same-named global at O${optLevel}`, () => {
		const source = `target = { value = 999 }
local function dormant()
	local target = { value = 17 }
	return target.value
end
halt_until_irq
return dormant
`;
		const { runtime, bridge, analysis } = createIntellisenseRuntime(source, optLevel);
		runtime.machine.cpu.reset();
		runGuestToHalt(runtime.machine.cpu, 1000);
		const result = readRuntimeLuaValue(runtime, bridge.sources, createRuntimeFaultState(), bridge.suspendedGuest,
			analysis, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['target', 'value'], 4, 9);
		assert.deepEqual(result, { kind: 'unavailable', reason: 'not_in_scope' });
	});

	test(`suspended inspection reads no caller register or global for an uncaptured enclosing local at O${optLevel}`, () => {
		const source = `target = { value = 999 }
local target = { value = 17 }
local function probe()
	halt_until_irq
	return 1
end
return probe(), target.value
`;
		const { runtime, bridge, analysis } = createIntellisenseRuntime(source, optLevel);
		runtime.machine.cpu.reset();
		runGuestToHalt(runtime.machine.cpu, 10000);
		const result = readRuntimeLuaValue(runtime, bridge.sources, createRuntimeFaultState(), bridge.suspendedGuest,
			analysis, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['target', 'value'], 4, 2);
		assert.deepEqual(result, { kind: 'unavailable', reason: 'not_in_scope' });
	});

	test(`suspended inspection preserves a nil local at O${optLevel}`, () => {
		const source = `input_value = nil
local table = input_value
halt_until_irq
return table
`;
		const { runtime, bridge, analysis } = createIntellisenseRuntime(source, optLevel);

		runtime.machine.cpu.reset();
		runGuestToHalt(runtime.machine.cpu, 1000);
		const result = readRuntimeLuaValue(runtime, bridge.sources, createRuntimeFaultState(), bridge.suspendedGuest,
			analysis, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['table'], 4, 8);
		assert.equal(result.kind, 'value');
		if (result.kind === 'value') assert.equal(valueTag(result.value), ValueTag.Nil);
	});

	test(`suspended inspection selects the written local rather than the innermost same name at O${optLevel}`, () => {
		const source = `local value = { number = 11 }
do
	local value = { number = 22 }
	halt_until_irq
	output = value
end
return value
`;
		const { runtime, bridge, analysis } = createIntellisenseRuntime(source, optLevel);
		runtime.machine.cpu.reset();
		runGuestToHalt(runtime.machine.cpu, 1000);
		const fault = createRuntimeFaultState();
		for (const [line, column, expected] of [[7, 8, 11], [5, 11, 22]]) {
			const result = readRuntimeLuaValue(runtime, bridge.sources, fault, bridge.suspendedGuest,
				analysis, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['value', 'number'], line, column);
			assert.equal(result.kind, 'value');
			if (result.kind === 'value') assert.equal(result.value, valueInteger(expected));
		}
	});

	test(`suspended inspection does not read a caller local before its initializer returns at O${optLevel}`, () => {
		const source = `local function make()
	halt_until_irq
	return 42
end
local pending = make()
return pending
`;
		const { runtime, bridge, analysis } = createIntellisenseRuntime(source, optLevel);
		runtime.machine.cpu.reset();
		runGuestToHalt(runtime.machine.cpu, 1000);
		const result = readRuntimeLuaValue(runtime, bridge.sources, createRuntimeFaultState(), bridge.suspendedGuest,
			analysis, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['pending'], 6, 8);
		assert.deepEqual(result, { kind: 'unavailable', reason: 'not_in_scope' });
	});
}

test('suspended inspection borrowers release on invalidation and before an explicit guest call', () => {
	const { runtime, bridge } = createIntellisenseRuntime('callback = function() return 7 end\nhalt_until_irq');
	runtime.machine.cpu.reset();
	runGuestToHalt(runtime.machine.cpu, 10_000);
	const guest = bridge.suspendedGuest, events: string[] = [];
	const releaseFirst = guest.onDidInvalidate(() => { events.push('first'); releaseFirst(); });
	const releaseSecond = guest.onDidInvalidate(() => { events.push('second'); releaseSecond(); });
	guest.invalidate(); guest.invalidate();
	assert.deepEqual(events, ['first', 'second']);
	const releaseThird = guest.onDidInvalidate(() => { events.push('call'); releaseThird(); });
	guest.callClosure(guest.global('callback'));
	assert.deepEqual(events, ['first', 'second', 'call']);
});

test('suspended inspection requires installed source correspondence, and regains it after Undo', async () => {
	const source = 'local target = 42\nhalt_until_irq\nreturn target';
	const { runtime, bridge, analysis } = createIntellisenseRuntime(source);
	runtime.machine.cpu.reset();
	runGuestToHalt(runtime.machine.cpu, 10_000);
	const fault = createRuntimeFaultState();
	const changed = buildLuaSemanticWorkspaceSnapshot(...createResourceModuleProjectFixture([buildResourceLuaSemanticFixtureFile(source.replace('target', 'edited'), runtimeResource)], [])).getFileData(resourceIdentityKey(runtimeResource))!;
	assert.deepEqual(readRuntimeLuaValue(runtime, bridge.sources, fault, bridge.suspendedGuest,
		changed, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['target'], 3, 8), { kind: 'unavailable', reason: 'source_changed' });
	const result = readRuntimeLuaValue(runtime, bridge.sources, fault, bridge.suspendedGuest, analysis, runtimeResource, SYSTEM_RESOURCE_DOMAIN, ['target'], 3, 8);
	assert.equal(result.kind, 'value');
	if (result.kind === 'value') assert.equal(result.value, valueInteger(42));
	const { inspectLuaRuntimeExpression } = await intellisenseEngineModulePromise;
	assert.equal(inspectLuaRuntimeExpression(bridge.sources, bridge.suspendedGuest, fault, runtime, 'target()', runtimeResource, analysis, 3, 8), null,
		'only read-only identifier paths enter runtime inspection');
});

