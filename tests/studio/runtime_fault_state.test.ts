import { integerConstant } from '../../toolchain/ts/lua/number';
import { TEST_SYSTEM_CONTEXT_ID } from '../helpers/runtime_sources';
import { IO_SYS_CONTROL, SYS_CONTROL_SUPERVISOR_FAULT, SYS_CONTROL_SUPERVISOR_FAULT_PUBLISH } from '../../machine/ts/spec/bmsx/io';
import { runToSupervisorFault } from '../helpers/supervisor_fault';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createRuntimeFaultState } from '../../ide/runtime/fault_state';
import { createBlua32SystemSourceImage } from '../../ide/runtime/sources';
import { SuspendedGuestSession } from '../../ide/runtime/suspended_guest';
import { handleSupervisorFault } from '../../ide/workbench/runtime_errors';
import {
	registerLuaSourceRecord,
	type LuaSourceRegistry,
} from '../../ide/runtime/source_registry';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { encodeFixedValueCount } from '../../machine/ts/spec/blua32/opcode';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { RAM_CODE_FIXTURE_BYTES, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ, writeRamFunction } from '../helpers/blua32';
import { readBlua32CompiledSource } from '../../toolchain/ts/rompack/blua32_sources';
import {
	createTestRuntime,
	createTestSystemImageRuntimeSourceState,
} from '../helpers/runtime_sources';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
test('fault snapshots retain mapped runtime functions as instruction frames', () => {
	const sourcePath = 'runtime_fault_state.lua';
	const source = 'halt_until_irq()';
	const sourceRange = {
		path: 'runtime_fault_state',
		start: { line: 1, column: 1 },
		end: { line: 1, column: source.length + 1 },
	};
	const linkedCode = new Uint8Array(8 * INSTRUCTION_BYTES);
	writeAD(linkedCode, 0, Bc.RET, 0, 1);
	writeABC(linkedCode, 1, Bc.CALL, 0, encodeFixedValueCount(0), 0);
	writeAD(linkedCode, 2, Bc.RET, 0, 1);
	writeAD(linkedCode, 3, Bc.LOADK, 1, 0);
	writeAD(linkedCode, 4, Bc.LOADK, 2, 1);
	writeABC(linkedCode, 5, Bc.STW, 2, 1, 0);
	writeAD(linkedCode, 6, Bc.HALT, 0, 0);
	writeAJ(linkedCode, 7, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({
		text: linkedCode,
		functions: [
			{ firstWord: 0, wordCount: 1, maxStack: 1 },
			{ firstWord: 1, wordCount: 2, maxStack: 1 },
			{ firstWord: 3, wordCount: 5, maxStack: 3, numParams: 1 },
		],
		constants: [integerConstant(IO_SYS_CONTROL), integerConstant(SYS_CONTROL_SUPERVISOR_FAULT | SYS_CONTROL_SUPERVISOR_FAULT_PUBLISH)],
		functionIds: ['startup', 'source_target', 'exception'],
		debugRanges: [sourceRange, sourceRange, null, null, null, null, null, null],
		startupFunctionIndex: 0,
		irqFunctionIndex: 2,
		exceptionFunctionIndex: 2,
	}, RAM_CODE_FIXTURE_BYTES);
	const runtime = createTestRuntime(image.romBytes);
	const cpu = runtime.machine.cpu;
	cpu.reset();
	assert.equal(cpu.run(100), RunResult.Halted, 'the startup function returns at once');

	const functionAddress = image.image.header.bssAddress;
	const codeAddress = functionAddress + 0x100;
	const memory = runtime.machine.memory;
	const mappedCode = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeABC(mappedCode, 0, Bc.CALL, 0, encodeFixedValueCount(0), 0);
	writeAD(mappedCode, 1, Bc.RET, 0, 0);
	writeRamFunction(memory, functionAddress, codeAddress, mappedCode);
	cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, functionAddress);
	runToSupervisorFault(runtime);

	const luaSources: LuaSourceRegistry = {
		records: [],
		path2lua: {},
		module2lua: {},
		entrySourcePath: sourcePath,
		projectRootPath: '',
		can_boot_from_source: true,
		revision: 0,
	};
	registerLuaSourceRecord(luaSources, {
		resid: sourcePath,
		type: 'lua',
		src: source,
		base_src: source,
		source_path: sourcePath,
		normalized_source_path: `workspace/${sourcePath}`,
		module_path: 'runtime_fault_state',
		update_timestamp: 0,
		base_update_timestamp: 0,
		generated: false,
		sourceKind: 'project', program_module: true,
	});
	const sources = createTestSystemImageRuntimeSourceState(image.romBytes, luaSources);
	// The hand-written instruction fixture supplies its own exact source proof;
	// the ROM deliberately has no packed source directory.
	sources.currentBlua32Media = { ...sources.currentBlua32Media,
		system: createBlua32SystemSourceImage(image.image, image.symbols, image.biosImports,
			new Map([[sourceRange.path, { displayPath: sourcePath, content: { kind: 'text', text: source } }]]), TEST_SYSTEM_CONTEXT_ID) };
	const fault = createRuntimeFaultState();
	const messages: string[] = [];
	const logOutput = {
		log: (_level: number, message: string) => {
			messages.push(message);
		},
	};
	handleSupervisorFault(
		logOutput,
		fault,
		sources,
		runtime,
		new SuspendedGuestSession(runtime),
	);

	assert.equal(fault.lastCpuFaultSnapshot.length, 1);
	assert.equal(fault.lastCpuFaultSnapshot[0].functionIndex, -1);
	assert.equal(fault.lastCpuFaultSnapshot[0].codeAddress, codeAddress);
	assert.equal(fault.lastLuaCallStack[0].functionName, `function@${functionAddress.toString(16)}`);
	assert.equal(fault.lastLuaCallStack[0].kind, 'instruction');
	assert.equal(fault.lastLuaCallStack[0].instructionAddress, codeAddress);
	assert.equal(fault.faultSnapshot.resource, undefined, 'unmapped RAM instructions do not fabricate an authored entry source');
	assert.match(messages.join('\n'), /op=CALL/);

	cpu.reset();
	assert.equal(cpu.run(100), RunResult.Halted, 'the startup function returns at once');
	const mappedCallerCode = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeAD(mappedCallerCode, 0, Bc.CLOSUREREG, 0, 0);
	writeABC(mappedCallerCode, 1, Bc.CALL, 0, encodeFixedValueCount(0), 0);
	writeAD(mappedCallerCode, 2, Bc.RET, 0, 0);
	writeRamFunction(memory, functionAddress, codeAddress, mappedCallerCode, { numParams: 1 });
	cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, functionAddress);
	cpu.activeThread.currentFrame!.registers.setInteger(0, image.symbols.functionAddresses[1]);
	runToSupervisorFault(runtime);

	const mixedFault = createRuntimeFaultState();
	handleSupervisorFault(
		logOutput,
		mixedFault,
		sources,
		runtime,
		new SuspendedGuestSession(runtime),
	);
	assert.equal(mixedFault.lastCpuFaultSnapshot.length, 2);
	const sourceFrame = mixedFault.lastLuaCallStack[0];
	assert.equal(sourceFrame.functionName, 'source_target');
	assert.ok(sourceFrame.kind === 'source');
	assert.deepEqual(sourceFrame.resource, { contextId: TEST_SYSTEM_CONTEXT_ID, path: sourcePath });
	assert.equal(readBlua32CompiledSource(mixedFault.faultSnapshot.details.sources.get(sourceFrame)!), source);
	assert.equal(mixedFault.lastLuaCallStack[1].functionName, `function@${functionAddress.toString(16)}`);
	assert.equal(mixedFault.lastLuaCallStack[1].kind, 'instruction');
	assert.equal(mixedFault.lastLuaCallStack[1].instructionAddress, codeAddress + INSTRUCTION_BYTES);
	assert.deepEqual(mixedFault.faultSnapshot.resource, { contextId: TEST_SYSTEM_CONTEXT_ID, path: sourcePath });

});
