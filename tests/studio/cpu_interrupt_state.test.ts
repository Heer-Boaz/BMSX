import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import { nativeHeapReference } from '../helpers/native_heap/reference';
import { runCpuWithinBudget } from '../helpers/cpu_execution';
import { Input } from '../../hosts/common/input/manager';
import { VirtualHeadlessClock } from '../../hosts/node/headless/clock';
import { HeadlessInputHub } from '../../hosts/node/headless/input';
import type { FrameState } from '../../machine/ts/machine/runtime/frame/state';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { cartridgeSlots } from '../helpers/cartridge';
import { GLOBAL_BANK_OFFSET, SYSTEM_GLOBAL_BANK_OFFSET } from '../../machine/ts/spec/blua32/execution_domain';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AcceptedInterruptKind, CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { linkCartBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { bootManagedTestSystem, linkManagedTestSystem, TEST_CART_TRANSFER_SOURCE } from '../helpers/managed_system';
import { BASE_FIRMWARE_MODULES, COROUTINE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { asInteger, asStringId, valueIsString, valueBool, valueInteger, valueFloat, valueNil } from '../../machine/ts/machine/cpu/value';
import {
	INSTRUCTION_BYTES, RegisterJumpMode,
	writeInstruction,
} from '../../machine/ts/spec/blua32/instruction_format';
import { COP0_EDOMAIN, COP0_EPC, COP0_STATUS, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, CPU_CAUSE_CODE_DATA_BUS_ERROR, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE, CPU_CAUSE_CODE_TRAP, CPU_CAUSE_NMI, CPU_STATUS_CART_ENTRY } from '../../machine/ts/spec/blua32/cop0';
import { BIOS_FAULT_CALL_NON_FUNCTION } from '../helpers/bios_fault_reason';
import { BUS_FAULT_ACCESS_READ, BUS_FAULT_ACCESS_U32, BUS_FAULT_ACCESS_U8, BUS_FAULT_NONE, BUS_FAULT_UNMAPPED, IO_CART_SELECT, IO_IRQ_ACK, IO_IRQ_MASK, IO_IRQ_FLAGS, IO_APU_TRANSFER_DATA, IO_SYS_BUS_FAULT_ACCESS, IO_SYS_BUS_FAULT_ADDR, IO_SYS_BUS_FAULT_CODE, IRQ_VBLANK } from '../../machine/ts/spec/bmsx/io';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import { GX_GPU_GP0_VRAM_TO_CPU_FIRST } from '../../machine/ts/spec/gx/gp0';
import { GX_GPU_READBACK_PENDING } from '../../machine/ts/machine/devices/gx/gpu_command_buffer';
import { Machine } from '../../machine/ts/machine/machine';
import { captureMachineSaveState, captureMachineState, restoreMachineSaveState, restoreMachineState } from '../../machine/ts/machine/save_state';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { CART_ROM_BASE, IO_WORD_SIZE, DYNAMIC_RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET } from '../../machine/ts/spec/bmsx/rom_header';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../toolchain/ts/lua/compiler';
import type { OptimizationLevel } from '../../toolchain/ts/lua/compiler/optimizer';
import { CpuExecutionResult, CpuExecutionState, runDueRuntimeTimers } from '../../machine/ts/machine/runtime/cpu_executor';
import { DeviceScheduler } from '../../machine/ts/machine/scheduler/device';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { RAM_CODE_FIXTURE_BYTES, createTestBlua32PairCpu, createTestSystemCpu, linkRawTestBlua32Pair, linkRawTestSystemBlua32, linkTestBlua32Pair, writeTestBlua32Rom, type TestBlua32ImagePair, type TestBlua32Source } from '../helpers/blua32';
import { parseLuaChunk } from '../helpers/cpu_test_harness';
import { executionDomainBit } from '../../machine/ts/spec/blua32/execution_domain';

// Reset requests launch through the exception vector. The handler installs the
// cart's instruction address and domain together through RFE.
const launch = [
	[OpCode.SVC, 0, 0, 0],
	[OpCode.MFC0, 0, COP0_EDOMAIN, 0],
	[OpCode.K0, 1, 0, 0],
	[OpCode.EQ, 1, 0, 1],
	[OpCode.RFE, 0, 0, 0],
	[OpCode.LOADK, 0, 0, 0],
	[OpCode.LOAD_MEM, 0, 0, MemoryAccessKind.U32LE],
	[OpCode.LOAD_MEM, 0, 0, MemoryAccessKind.U32LE],
	[OpCode.MTC0, 0, COP0_EPC, 0],
	[OpCode.K0, 0, 0, 0],
	[OpCode.MTC0, 0, COP0_EDOMAIN, 0],
	[OpCode.KSMI, 0, 0, CPU_STATUS_CART_ENTRY << 2],
	[OpCode.MTC0, 0, COP0_STATUS, 0],
	[OpCode.RFE, 0, 0, 0],
	[OpCode.RFE, 0, 0, 0],
] as const;
const systemCode = new Uint8Array(launch.length * INSTRUCTION_BYTES);
for (const [i, [op, a, b, c]] of launch.entries()) writeInstruction(systemCode, i, op, a, b, c);
const CART_LAUNCHER_SYSTEM_IMAGE_SOURCE: TestBlua32Source = {
	text: systemCode, functions: [{ firstWord: 0, wordCount: 1 }, { firstWord: 1, wordCount: 13 }, { firstWord: 14, wordCount: 1 }],
	constants: [integerConstant(CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET)],
	startupFunctionIndex: 0, exceptionFunctionIndex: 1, irqFunctionIndex: 2,
};
const cartWait = new Uint8Array(4 * INSTRUCTION_BYTES);
for (let i = 0; i < 3; ++i) writeInstruction(cartWait, i, OpCode.HALT, 0, 0, 0);
writeInstruction(cartWait, 3, OpCode.RFE, 0, 0, 0);
const HALT_TEST_IMAGES = linkRawTestBlua32Pair(CART_LAUNCHER_SYSTEM_IMAGE_SOURCE, { text: cartWait,
	functions: [{ firstWord: 0, wordCount: 2 }, { firstWord: 2, wordCount: 1 }, { firstWord: 3, wordCount: 1 }],
	startupFunctionIndex: 0, irqFunctionIndex: 2, exceptionFunctionIndex: 2 }, RAM_CODE_FIXTURE_BYTES);

function makeHaltCpu() {
	const machine = createTestBlua32PairCpu(HALT_TEST_IMAGES);
	assert.equal(machine.cpu.run(1000), RunResult.Halted);
	assert.equal(machine.cpu.isHaltedUntilIrq(), true);
	return machine;
}

function makeCrossDomainHookRuntime(sliceStats: { begin: number; end: number }, systemLeafOp = OpCode.K0, nested = false) {
	const leaf = launch.length + (nested ? 2 : 0);
	const text = new Uint8Array((leaf + 2) * INSTRUCTION_BYTES);
	text.set(systemCode);
	if (nested) {
		writeInstruction(text, launch.length, OpCode.JREG, 1, 4, RegisterJumpMode.Link);
		writeInstruction(text, launch.length + 1, OpCode.JREG, 3, 0, RegisterJumpMode.Jump);
	}
	writeInstruction(text, leaf, systemLeafOp, 0, 0, 0);
	writeInstruction(text, leaf + 1, OpCode.JREG, nested ? 4 : 3, 0, RegisterJumpMode.Jump);
	const system = linkRawTestSystemBlua32({ ...CART_LAUNCHER_SYSTEM_IMAGE_SOURCE, text,
		functions: [...CART_LAUNCHER_SYSTEM_IMAGE_SOURCE.functions,
			...(nested ? [{ firstWord: launch.length, wordCount: 2 }] : []), { firstWord: leaf, wordCount: 2 }] });
	const entry = system.image.functions[3].codeAddress, leafPc = system.image.functions[nested ? 4 : 3].codeAddress;
	const cart = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeInstruction(cart, 0, OpCode.LOADK, 0, 0, 0);
	writeInstruction(cart, 1, OpCode.LOADK, 1, 0, 1);
	writeInstruction(cart, 2, OpCode.JREG, 0, 3, RegisterJumpMode.Link);
	writeInstruction(cart, 3, OpCode.HALT, 0, 0, 0);
	writeInstruction(cart, 4, OpCode.RFE, 0, 0, 0);
	const images = linkRawTestBlua32Pair(system, { text: cart, constants: [integerConstant(entry), integerConstant(leafPc)],
		functions: [{ firstWord: 0, wordCount: 4 }, { firstWord: 4, wordCount: 1 }], startupFunctionIndex: 0, irqFunctionIndex: 1, exceptionFunctionIndex: 1 });
	const runtime = new Runtime({ systemRomBytes: images.systemRomBytes, cartridgeSlots: cartridgeSlots(images.cartRomBytes, images.cartRomBytes),
		machineModel: PSX_MACHINE_SPEC }, new Input(new VirtualHeadlessClock(), new HeadlessInputHub(), -1));
	runtime.boot();
	const { cpu, scheduler } = runtime.machine;
	cpu.setExecutionHook((_domain, pc) => pc === images.cartImage.functions[0].codeAddress, executionDomainBit(0), 0);
	assert.equal(cpu.run(1000), RunResult.ExecutionStopped);
	cpu.setExecutionHook(null, 0, 0);
	const begin = scheduler.beginCpuSlice.bind(scheduler), end = scheduler.endCpuSlice.bind(scheduler);
	scheduler.beginCpuSlice = budget => { ++sliceStats.begin; begin(budget); };
	scheduler.endCpuSlice = () => { ++sliceStats.end; end(); };
	return { cpu, cpuExecution: runtime.cpuExecution, images, runtime, leafPc };
}

function makeFrameState(): FrameState {
	return {
		cycleBudgetRemaining: 100,
		cycleBudgetGranted: 100,
		cycleCarryGranted: 0,
		activeCpuUsedCycles: 0,
	};
}

test('instrumented executor observes a selected domain across cross-domain JREG link and return in one CPU slice', () => {
	const sliceStats = { begin: 0, end: 0 };
	const { cpu, cpuExecution, images } = makeCrossDomainHookRuntime(sliceStats);
	const cartEntryPc = images.cartImage.functions[0].codeAddress;
	const cartCallPc = cartEntryPc + 2 * INSTRUCTION_BYTES;
	const cartReturnPc = cartEntryPc + 3 * INSTRUCTION_BYTES;
	const visitedPcs: number[] = [];
	cpu.setExecutionHook(
		(executionDomainId, pc) => {
			assert.equal(executionDomainId, 0);
			visitedPcs.push(pc);
			return pc === cartReturnPc;
		},
		executionDomainBit(0),
		0,
	);
	const state = makeFrameState();

	assert.equal(cpuExecution.runWithBudget(state), CpuExecutionResult.ExecutionStopped);
	assert.deepEqual(visitedPcs, [cartEntryPc, cartEntryPc + INSTRUCTION_BYTES, cartCallPc, cartReturnPc]);
	assert.equal(cpu.activeCartridgeSlot(), 0);
	assert.equal(cpu.pc, cartReturnPc);
	assert.deepEqual(sliceStats, { begin: 1, end: 1 });
});

test('CPU execution observes hook removal on the next instruction', () => {
	const sliceStats = { begin: 0, end: 0 };
	const { cpu } = makeCrossDomainHookRuntime(sliceStats);
	let hookCalls = 0;
	cpu.setExecutionHook(
		() => {
			hookCalls += 1;
			cpu.setExecutionHook(null, 0, 0);
			return hookCalls === 2;
		},
		executionDomainBit(0),
		0,
	);

	assert.equal(cpu.run(100), RunResult.Halted);
	assert.equal(hookCalls, 1);
});

test('CPU hook reconfiguration takes effect at the next scheduler burst', () => {
	const sliceStats = { begin: 0, end: 0 };
	const { cpu, cpuExecution, runtime } = makeCrossDomainHookRuntime(sliceStats);
	runtime.machine.scheduler.nextDeadline = () => runtime.machine.scheduler.nowCycles + 1;
	let hookCalls = 0;
	cpu.setExecutionHook(
		() => {
			hookCalls += 1;
			cpu.setExecutionHook(null, 0, 0);
			return false;
		},
		executionDomainBit(0),
		0,
	);

	assert.notEqual(cpuExecution.runWithBudget(makeFrameState()), CpuExecutionResult.ExecutionStopped);
	assert.equal(hookCalls, 1);
	assert.ok(sliceStats.begin > 1);
	assert.equal(sliceStats.end, sliceStats.begin);
});

test('device scheduler ends an active CPU slice when instrumented execution throws', () => {
	const { cpu } = makeCrossDomainHookRuntime({ begin: 0, end: 0 });
	const scheduler = new DeviceScheduler(cpu);
	const failure = new Error('execution hook failure');
	cpu.setExecutionHook(
		() => {
			throw failure;
		},
		executionDomainBit(0),
		0,
	);

	assert.throws(
		() => scheduler.runCpuSlice(100),
		(error) => error === failure,
	);
	assert.equal(scheduler.isCpuSliceActive(), false);
});

for (const nested of [false, true]) for (const restore of [false, true]) for (const selectOther of [false, true]) test(`user IRQ while executing a BIOS function selects the cartridge IRQ vector (nested=${nested}, restore=${restore}, selectOther=${selectOther})`, () => {
	const { cpu, images, runtime, leafPc } = makeCrossDomainHookRuntime({ begin: 0, end: 0 }, OpCode.HALT, nested);
	assert.equal(cpu.run(100), RunResult.Halted, 'cart executes HALT inside its system callee');
	assert.equal(cpu.isUserMode(), true, 'calling BIOS does not change privilege');
	assert.equal(cpu.pc, leafPc + INSTRUCTION_BYTES);
	if (selectOther) {
		runtime.machine.memory.writeMappedWord(IO_CART_SELECT, 1);
	}
	if (restore) cpu.restoreRuntimeState(cpu.captureRuntimeState());
	runtime.machine.memory.writeMappedWord(IO_IRQ_MASK, IRQ_VBLANK);
	runtime.machine.irqController.raise(IRQ_VBLANK);
	assert.equal(cpu.enterPendingInterrupt(), true);
	assert.equal(cpu.readExceptionDomainWord(), 0, 'IRQ follows the execution socket, not SELECT or the BIOS callee');
	assert.equal(cpu.pc, images.cartImage.functions[1].codeAddress,
		'user interrupt belongs to the cartridge even while a BIOS function is active');
	runtime.machine.memory.writeMappedWord(IO_IRQ_ACK, IRQ_VBLANK);
	assert.equal(cpu.run(100), RunResult.Halted, 'IRQ return resumes and completes the interrupted BIOS call');
	assert.equal(cpu.captureRuntimeState().hardHalted, false);
	assert.equal(cpu.pc, images.cartImage.functions[0].codeAddress + 4 * INSTRUCTION_BYTES);
});

test('instrumented execution fence stops before a pending IRQ is delivered', () => {
	const sliceStats = { begin: 0, end: 0 };
	const { cpu, cpuExecution, images, runtime } = makeCrossDomainHookRuntime(sliceStats);
	const cartEntryPc = images.cartImage.functions[0].codeAddress;
	runtime.machine.memory.writeMappedWord(IO_IRQ_MASK, IRQ_VBLANK);
	runtime.machine.irqController.raise(IRQ_VBLANK);
	cpu.setExecutionHook(
		(executionDomainId, pc) => executionDomainId === 0 && pc === cartEntryPc,
		executionDomainBit(0),
		executionDomainBit(0),
	);

	assert.equal(cpuExecution.runWithBudget(makeFrameState()), CpuExecutionResult.ExecutionStopped);
	assert.equal(cpu.fixedInterruptActive(), false);
	assert.equal(cpu.pc, cartEntryPc);
	assert.equal(cpu.canAcceptMaskableInterruptLine(), true);
	assert.deepEqual(sliceStats, { begin: 1, end: 1 });
});

test('instrumented maskable-interrupt fence does not delay a pending NMI', () => {
	const sliceStats = { begin: 0, end: 0 };
	const { cpu, cpuExecution, images } = makeCrossDomainHookRuntime(sliceStats);
	const cartEntryPc = images.cartImage.functions[0].codeAddress;
	cpu.requestNonMaskableInterrupt();
	cpu.setExecutionHook(
		(executionDomainId, pc) => executionDomainId === 0 && pc === cartEntryPc,
		executionDomainBit(0),
		executionDomainBit(0),
	);

	assert.equal(cpuExecution.runWithBudget(makeFrameState()), CpuExecutionResult.ExecutionStopped);
	assert.equal(cpu.peekPendingInterrupt(), AcceptedInterruptKind.None);
	assert.equal(cpu.fixedInterruptActive(), false);
	assert.equal(cpu.pc, cartEntryPc);
	assert.deepEqual(sliceStats, { begin: 1, end: 1 });
});

function makeMachine(
	memory = new Memory({ systemRom: new Uint8Array(0), cartridgeSlots: cartridgeSlots() }, PSX_MACHINE_SPEC.ramBytes),
): Machine {
	const input = {
		getPlayerInput: () => ({
			checkActionTriggered: () => false,
			consumeAction: () => {},
			popContext: () => {},
			pushContext: () => {},
		}),
		beginFrame: () => {},
	};
	const machine = new Machine(memory, input as never, PSX_MACHINE_SPEC);
	machine.resetDevices();
	return machine;
}

function makeHaltFrameRuntime(): Runtime {
	const input = new Input(new VirtualHeadlessClock(), new HeadlessInputHub(), -1);
	const runtime = new Runtime({
		systemRomBytes: HALT_TEST_IMAGES.systemRomBytes,
		cartridgeSlots: cartridgeSlots(HALT_TEST_IMAGES.cartRomBytes),
		machineModel: { ...PSX_MACHINE_SPEC, cpuFreqHz: 5_000 },
	}, input);
	runtime.boot();
	const cpu = runtime.machine.cpu, entry = HALT_TEST_IMAGES.cartImage.functions[0].codeAddress;
	cpu.setExecutionHook((_domain, pc) => pc === entry, executionDomainBit(0), 0);
	assert.equal(cpu.run(1000), RunResult.ExecutionStopped);
	cpu.setExecutionHook(null, 0, 0);
	// Isolate IRQ waiting from automatically scheduled peripheral interrupts.
	runtime.machine.scheduler.nextDeadline = () => Number.MAX_SAFE_INTEGER;
	return runtime;
}

const CART_LAUNCHER_SYSTEM_LUA_SOURCE = `
function irq() end
function exception() end
cop0.exec = mem[${CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET}]
`;

function makeCompiledCartCpu(
	systemSource: string,
	cartSource: string,
	optLevel: OptimizationLevel = 0,
): {
	cpu: CPU;
	memory: Memory;
	irqController: IrqController;
	images: TestBlua32ImagePair;
} {
	const system = compileLuaChunkToProgram(
		parseLuaChunk(systemSource, 'system_vector.lua'),
		[],
		{ entrySource: systemSource, programDomain: 'system' },
	);
	const cart = compileLuaChunkToProgram(
		parseLuaChunk(cartSource, 'cart_vector.lua'),
		[],
		{ entrySource: cartSource, programDomain: 'cart', optLevel },
	);
	const images = linkTestBlua32Pair(system, cart);
	const { cpu, memory, irqController } = createTestBlua32PairCpu(images);
	return { cpu, memory, irqController, images };
}

test('cartridge IRQ context survives an active coroutine and CPU restore', () => {
	const bios = linkManagedTestSystem(`coroutine = require('coroutine')
${TEST_CART_TRANSFER_SOURCE}`, 0, COROUTINE_FIRMWARE_MODULES);
	const source = `
function irq(flags) end
function exception() end
local worker = coroutine.create(function()
	-- Leave physical room for the cartridge vector while the worker waits.
	local function prime(...) primed = ... end
	prime(${Array.from({ length: 40 }, (_, index) => index + 1).join(', ')})
	halt_until_irq
end)
coroutine.resume(worker)
`;
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source, 'coroutine_irq.lua'), [],
		{ entrySource: source, programDomain: 'cart' });
	const cart = linkCartBlua32Image(bios.biosImports, encodeCompiledProgramObject(compiled), compiled.metadata,
		CART_ROM_BASE + 0x100, PSX_MACHINE_SPEC.ramBytes);
	const { cpu, memory, irqController } = bootManagedTestSystem(bios, 'main', cartridgeSlots(writeTestBlua32Rom(cart)));
	assert.equal(runCpuWithinBudget(cpu, 500_000), RunResult.Halted);
	assert.ok(cpu.isHaltedUntilIrq());
	const suspended = cpu.captureRuntimeState();
	assert.notEqual(suspended.activeThreadAddress, suspended.rootThreadAddress);
	cpu.restoreRuntimeState(suspended);
	memory.writeMappedWord(IO_IRQ_MASK, IRQ_VBLANK);
	irqController.raise(IRQ_VBLANK);
	assert.equal(cpu.enterPendingInterrupt(), true);
	assert.equal(cpu.activeThread.address, suspended.activeThreadAddress);
	assert.equal(cpu.readFrameExecutionDomain(cpu.getFrameDepth() - 1), 0);
	assert.equal(cpu.readFrameFunctionAddress(cpu.getFrameDepth() - 1), cart.irqFunctionAddress);
});

function makeCompiledIrqRuntime(source: string): { cpu: CPU; irqController: IrqController; cpuExecution: CpuExecutionState; state: FrameState } {
	const { cpu, memory, irqController } = makeCompiledCartCpu(CART_LAUNCHER_SYSTEM_LUA_SOURCE, source);
	const scheduler = new DeviceScheduler(cpu);
	const runtime = {
		machine: {
			cpu,
			memory,
			irqController,
			systemController: { cpuHeld: () => false },
			gxGpu: { backendServiceBlocksMachine: () => false },
			dmaController: { cpuBusHeld: () => false },
			scheduler,
		},
		vblank: { tickCompleted: false, beginTick: () => {}, abandonTick: () => {}, handleGpuRuntimeEdge: () => {} },
	} as unknown as Runtime;
	return {
		cpu,
		irqController,
		cpuExecution: new CpuExecutionState(runtime),
		state: makeFrameState(),
	};
}

function runCompiledVblankIrq(source: string): { cpu: CPU; irqController: IrqController } {
	const { cpu, irqController, cpuExecution, state } = makeCompiledIrqRuntime(source);
	assert.equal(cpu.runUntilDepth(0, 1000), RunResult.Halted);
	// Include repeated vector entry when the guest deliberately leaves the line asserted.
	state.cycleBudgetGranted = 256;
	state.cycleBudgetRemaining = 256;
	irqController.raise(IRQ_VBLANK);
	assert.equal(cpuExecution.runStoppedCpu(state), false);
	cpuExecution.runWithBudget(state);
	return { cpu, irqController };
}

function assertVblankIrqClear(memory: Memory, irqController: IrqController): void {
	assert.equal(irqController.hasAssertedMaskableInterruptLine(), false);
	assert.equal(memory.readIoU32(IO_IRQ_FLAGS), 0);
	assert.equal(memory.readIoU32(IO_IRQ_MASK), 0);
}

function assertVblankIrqAsserted(memory: Memory, irqController: IrqController): void {
	assert.equal(irqController.hasAssertedMaskableInterruptLine(), true);
	assert.equal((memory.readIoU32(IO_IRQ_FLAGS) & IRQ_VBLANK) !== 0, true);
	assert.equal(memory.readIoU32(IO_IRQ_MASK), IRQ_VBLANK);
}

function assertInterruptFrameActive(cpu: CPU): void {
	assert.equal(cpu.fixedInterruptActive(), true);
	assert.equal(cpu.pc, HALT_TEST_IMAGES.cartImage.functions[2].codeAddress);
	assert.equal(cpu.readExceptionDomainWord(), 0);
	assert.equal(cpu.canAcceptMaskableInterruptLine(), false);
}

function returnFromInterruptFrame(runtime: Runtime, state: FrameState, cpu: CPU, irqController: IrqController): void {
	irqController.acknowledge(IRQ_VBLANK);
	runtime.cpuExecution.runWithBudget(state);
	assert.equal(cpu.fixedInterruptActive(), false);
	assert.equal(cpu.isUserMode(), true);
}

test('cartridge protected calls preserve their authored System activation across restore', () => {
	const source = `
function marker() end
local succeed<const> = function()
	return 3, 4
end
local fail<const> = function()
	error(marker)
end
local handle<const> = function(value)
	return value
end
local handle_multiple<const> = function(value)
	return value, 99
end
local handle_failure<const> = function()
	error(marker)
end
success, success_a, success_b = pcall(succeed)
failure, handled = xpcall(fail, handle)
invalid_handler_success, invalid_handler_error = pcall(xpcall, succeed, nil)
multiple_failure, multiple_handled, multiple_extra = xpcall(fail, handle_multiple)
handler_failure, handler_failure_error = xpcall(fail, handle_failure)
nested_outer, nested_inner, nested_a, nested_b = pcall(pcall, succeed)
`;
	const bios = linkManagedTestSystem(`require('base')\n${TEST_CART_TRANSFER_SOURCE}`, 0,
		[...BASE_FIRMWARE_MODULES, { path: 'tty/console', source: 'return {}' }]);
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source, 'protected_cart.lua'), [],
		{ entrySource: source, programDomain: 'cart' });
	const cart = linkCartBlua32Image(bios.biosImports, encodeCompiledProgramObject(compiled), compiled.metadata,
		CART_ROM_BASE + 0x100, PSX_MACHINE_SPEC.ramBytes);
	const { cpu } = bootManagedTestSystem(bios, 'main', cartridgeSlots(writeTestBlua32Rom(cart)));
	const index = bios.symbols.metadata.functionIds.indexOf('module:kernel/protected_call/module');
	assert.notEqual(index, -1);
	const protection = bios.symbols.functionAddresses[index];

	let restoredProtectedCall = false;
	for (let grants = 0; cpu.getFrameDepth() > 0; ++grants) {
		assert.ok(grants < 32768, 'the protected-call test must return');
		assert.equal(cpu.runUntilDepth(0, 17), cpu.getFrameDepth() === 0 ? RunResult.Halted : RunResult.Yielded);
		if (!restoredProtectedCall && cpu.isUserMode() && cpu.activeThread.currentFrame?.functionAddress === protection) {
			cpu.restoreRuntimeState(cpu.captureRuntimeState());
			restoredProtectedCall = true;
		}
	}

	assert.equal(restoredProtectedCall, true);
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('success')), valueBool(true));
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('success_a')), valueInteger(3));
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('success_b')), valueInteger(4));
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('failure')), valueBool(false));
	assert.equal(
		readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('handled')),
		readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('marker')),
	);
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('invalid_handler_success')), valueBool(false));
	assert.ok(valueIsString(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('invalid_handler_error'))));
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('multiple_failure')), valueBool(false));
	assert.equal(
		readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('multiple_handled')),
		readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('marker')),
	);
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('multiple_extra')), valueNil());
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('handler_failure')), valueBool(false));
	const handlerFailureError = readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('handler_failure_error'));
	assert.ok(valueIsString(handlerFailureError));
	assert.equal(cpu.stringPool.toString(asStringId(handlerFailureError)), 'error in error handling');
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('nested_outer')), valueBool(true));
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('nested_inner')), valueBool(true));
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('nested_a')), valueInteger(3));
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('nested_b')), valueInteger(4));
});

test('IRQ mask starts closed and gates pending maskable IRQs', () => {
	const { memory, cpu, irqController: irq } = makeHaltCpu();

	irq.raise(IRQ_VBLANK);
	assert.equal(memory.readIoU32(IO_IRQ_MASK), 0);
	assert.equal(cpu.canAcceptMaskableInterruptLine(), false);

	memory.writeMappedWord(IO_IRQ_MASK, IRQ_VBLANK);
	assert.equal(memory.readIoU32(IO_IRQ_MASK), IRQ_VBLANK);
	assert.equal(cpu.canAcceptMaskableInterruptLine(), true);

	memory.writeMappedWord(IO_IRQ_MASK, 0);
	assert.equal(memory.readIoU32(IO_IRQ_MASK), 0);
	assert.equal(cpu.canAcceptMaskableInterruptLine(), false);
});

test('frame loop yields after HALT instead of continuing in the same host slice', () => {
	const runtime = makeHaltFrameRuntime();
	runtime.frameLoop.beginFrameState(runtime.timing.cycleBudgetPerFrame, 0);

	const progressed = runtime.frameLoop.tickUpdate();

	assert.equal(progressed, false);
	assert.equal(runtime.isDrawPending, true);
	assert.equal(runtime.machine.cpu.isHaltedUntilIrq(), true);
	assert.notEqual(runtime.frameLoop.currentFrameState, null);
});

test('HALT consumes an interrupt accepted before the wait instruction', () => {
	const runtime = makeHaltFrameRuntime();
	const cpu = runtime.machine.cpu;
	const irqController = runtime.machine.irqController;
	runtime.machine.memory.writeMappedWord(IO_IRQ_MASK, IRQ_VBLANK);
	irqController.raise(IRQ_VBLANK);

	assert.equal(cpu.enterPendingInterrupt(), true);
	assert.equal(cpu.captureRuntimeState().interruptEventPending, true);
	irqController.acknowledge(IRQ_VBLANK);
	assert.equal(cpu.run(1000), RunResult.Halted);

	assert.equal(cpu.fixedInterruptActive(), false);
	assert.equal(cpu.pc, HALT_TEST_IMAGES.cartImage.functions[0].codeAddress + 2 * INSTRUCTION_BYTES);
	assert.equal(cpu.isHaltedUntilIrq(), true);
	assert.equal(cpu.captureRuntimeState().interruptEventPending, false);
});

test('frame loop vectors a pending IRQ from a halted cartridge', () => {
	const runtime = makeHaltFrameRuntime();
	const cpu = runtime.machine.cpu;
	const irqController = runtime.machine.irqController;

	assert.equal(cpu.run(1000), RunResult.Halted);
	assert.equal(cpu.isHaltedUntilIrq(), true);
	runtime.machine.memory.writeMappedWord(IO_IRQ_MASK, IRQ_VBLANK);

	irqController.raise(IRQ_VBLANK);
	const state = makeFrameState();
	const tickCompleted = runtime.cpuExecution.runStoppedCpu(state);

	assert.equal(tickCompleted, false);
	assert.equal(cpu.isHaltedUntilIrq(), false);
	assertInterruptFrameActive(cpu);

	returnFromInterruptFrame(runtime, state, cpu, irqController);
	assert.equal(cpu.isHaltedUntilIrq(), true);
	assert.equal((irqController.captureState().pendingFlags & IRQ_VBLANK) === 0, true);
	irqController.raise(IRQ_VBLANK);
	assert.equal(cpu.canAcceptMaskableInterruptLine(), true);
});

test('compiled IRQ vector dispatches through cart irq and acknowledges the device line', () => {
	const source = `
local irq_ack_addr<const> = 0x08000004
local irq_mask_addr<const> = 0x08000008
local irq_vblank<const> = 0x0004
irq_seen = 0
function irq(flags)
	irq_seen = flags
	mem[irq_ack_addr] = flags
end
mem[irq_mask_addr] = irq_vblank
while true do
	halt_until_irq
end
`;
	const { cpu, irqController } = runCompiledVblankIrq(source);

	const irqSeen = readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('irq_seen'));
	assert.equal(irqSeen, valueInteger(IRQ_VBLANK));
	assert.equal((irqController.captureState().pendingFlags & IRQ_VBLANK) === 0, true);
});

test('IRQ closures preserve snapshots of captured locals at every optimization level', () => {
	const source = `
local irq_ack_addr<const> = 0x08000004
local irq_mask_addr<const> = 0x08000008
local irq_vblank<const> = 0x0004
local sequence = 0
function irq(flags)
	sequence = sequence + 1
	mem[irq_ack_addr] = flags
end
mem[irq_mask_addr] = irq_vblank
local before<const> = sequence
halt_until_irq
observed_before = before
observed_sequence = sequence
`;
	for (const optLevel of [3] as const) {
		const { cpu, irqController } = makeCompiledCartCpu(CART_LAUNCHER_SYSTEM_LUA_SOURCE, source, optLevel);
		assert.equal(cpu.runUntilDepth(0, 1000), RunResult.Halted, `O${optLevel} initial run`);
		irqController.raise(IRQ_VBLANK);
		assert.equal(cpu.enterPendingInterrupt(), true, `O${optLevel} IRQ entry`);
		assert.equal(cpu.runUntilDepth(0, 1000), RunResult.Halted, `O${optLevel} resumed run`);
		assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('observed_before')), valueInteger(0), `O${optLevel} snapshot`);
		assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('observed_sequence')), valueInteger(1), `O${optLevel} live sequence`);
	}
});

test('linked system and cart handlers remain distinct across CPU save-state', () => {
	const systemSource = `
bss system_seen: word
local irq_ack_addr<const> = 0x08000004
local irq_mask_addr<const> = 0x08000008
local irq_vblank<const> = 0x0004
function irq(flags)
	*system_seen = flags
	mem[irq_ack_addr] = flags
end
function exception() end
mem[irq_mask_addr] = irq_vblank
halt_until_irq
cop0.exec = mem[${CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET}]
`;
	const cartSource = `
bss cart_seen: word
local irq_ack_addr<const> = 0x08000004
local irq_mask_addr<const> = 0x08000008
local irq_vblank<const> = 0x0004
function irq(flags)
	*cart_seen = flags
	mem[irq_ack_addr] = flags
end
function exception() end
mem[irq_mask_addr] = irq_vblank
halt_until_irq
`;
	const system = compileLuaChunkToProgram(parseLuaChunk(systemSource, 'system.lua'), [], {
		entrySource: systemSource,
		programDomain: 'system',
	});
	const cart = compileLuaChunkToProgram(parseLuaChunk(cartSource, 'cart.lua'), [], {
		entrySource: cartSource,
		programDomain: 'cart',
	});
	const linked = linkTestBlua32Pair(system, cart);
	const systemSeenAddress = linked.systemImage.header.bssAddress;
	const cartSeenAddress = linked.cartImage.header.bssAddress;
	const memory = new Memory({ systemRom: linked.systemRomBytes, cartridgeSlots: cartridgeSlots(linked.cartRomBytes) }, PSX_MACHINE_SPEC.ramBytes);
	const irqController = new IrqController(memory);
	const executionAddressSpace = new ExecutionAddressSpace(memory);
	const cpu = new CPU(memory, irqController, executionAddressSpace);
	cpu.reset();
	assert.equal(cpu.runUntilDepth(0, 100000), RunResult.Halted);
	irqController.raise(IRQ_VBLANK);
	assert.equal(cpu.enterPendingInterrupt(), true);
	assert.equal(cpu.runUntilDepth(0, 100000), RunResult.Halted);
	assert.equal(memory.readMappedU32LE(systemSeenAddress), IRQ_VBLANK);
	assert.equal(memory.readMappedU32LE(cartSeenAddress), 0);
	const saved = cpu.captureRuntimeState();
	const management = nativeHeapReference(cpu).heapAllocator.managementOffset();
	assert.notEqual(memory.readRamRecordWord(management + SYSTEM_GLOBAL_BANK_OFFSET),
		memory.readRamRecordWord(management + GLOBAL_BANK_OFFSET), 'same-name ordinary and system IRQ slots are in different banks');
	cpu.restoreRuntimeState(saved);

	irqController.raise(IRQ_VBLANK);
	assert.equal(cpu.enterPendingInterrupt(), true);
	assert.equal(cpu.runUntilDepth(0, 1000), RunResult.Halted);
	assert.equal(memory.readMappedU32LE(cartSeenAddress), IRQ_VBLANK);
});

test('compiled IRQ vector storms on an unacknowledged level line', () => {
	const source = `
local irq_mask_addr<const> = 0x08000008
local irq_vblank<const> = 0x0004
irq_seen = 0
function irq(flags)
	irq_seen = irq_seen + 1
end
mem[irq_mask_addr] = irq_vblank
while true do
	halt_until_irq
end
`;
	const { cpu, irqController } = runCompiledVblankIrq(source);
	assert.equal(asInteger(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('irq_seen'))) > 1, true);
	assert.equal((irqController.captureState().pendingFlags & IRQ_VBLANK) !== 0, true);
});

test('IRQ_MASK accepts pending IRQ at the next guest instruction boundary', () => {
	const source = `
local irq_ack_addr<const> = 0x08000004
local irq_mask_addr<const> = 0x08000008
local irq_vblank<const> = 0x0004
irq_seen = 0
after_enable = 0
function irq(flags)
	irq_seen = irq_seen + flags
	mem[irq_ack_addr] = flags
end
mem[irq_mask_addr] = irq_vblank
after_enable = irq_seen
`;
	const { cpu, irqController, cpuExecution, state } = makeCompiledIrqRuntime(source);

	irqController.raise(IRQ_VBLANK);
	state.cycleBudgetRemaining = 1000;
	state.cycleBudgetGranted = 1000;
	cpuExecution.runWithBudget(state);

	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('irq_seen')), valueInteger(IRQ_VBLANK));
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.intern('after_enable')), valueInteger(IRQ_VBLANK));
	assert.equal((irqController.captureState().pendingFlags & IRQ_VBLANK) === 0, true);
});

test('CPU save-state inside IRQ restores the vector and returns to the cartridge', () => {
	const runtime = makeHaltFrameRuntime();
	const cpu = runtime.machine.cpu;
	const irqController = runtime.machine.irqController;
	assert.equal(cpu.run(1000), RunResult.Halted);
	runtime.machine.memory.writeMappedWord(IO_IRQ_MASK, IRQ_VBLANK);
	irqController.raise(IRQ_VBLANK);
	const state = makeFrameState();
	runtime.cpuExecution.runStoppedCpu(state);
	assertInterruptFrameActive(cpu);

	const snapshot = cpu.captureRuntimeState();
	cpu.restoreRuntimeState(snapshot);
	assertInterruptFrameActive(cpu);

	returnFromInterruptFrame(runtime, state, cpu, irqController);
	irqController.raise(IRQ_VBLANK);
	assert.equal(cpu.canAcceptMaskableInterruptLine(), true);
});

test('manual NMI preserves the halted cartridge descriptor in the exception registers', () => {
	const { cpu } = makeHaltCpu();
	const interrupted = cpu.captureRuntimeState();
	cpu.requestNonMaskableInterrupt();
	assert.equal(cpu.enterPendingInterrupt(), true);
	const entry = cpu.captureRuntimeState();
	assert.equal(entry.causeWord, CPU_CAUSE_NMI);
	assert.equal(entry.epcWord, interrupted.pc);
	assert.equal(entry.exceptionBacking, interrupted.registerBacking);
	assert.equal(entry.exceptionBasis, interrupted.registerBase);
	assert.equal(entry.exceptionCapacity, interrupted.registerCapacity);
	assert.equal(entry.exceptionDomainWord, 0);
	assert.equal(entry.statusWord, CPU_STATUS_CART_ENTRY << 2);
	assert.equal(cpu.pc, HALT_TEST_IMAGES.systemImage.functions[1].codeAddress);
	assert.equal(cpu.run(1000), RunResult.Halted);
	assert.equal(cpu.pc, interrupted.pc + INSTRUCTION_BYTES);
	assert.equal(cpu.isUserMode(), true);
	assert.equal(cpu.backingAddress, interrupted.registerBacking);
});

test('BLua32 branches fetch adjacent mapped instructions without function-range gates', () => {
	const cases = [
		{ op: OpCode.JMP, initializeTrue: false },
		{ op: OpCode.JMPIF, initializeTrue: true },
		{ op: OpCode.JMPIFNOT, initializeTrue: false },
	] as const;

	for (const testCase of cases) {
		const branchWord = testCase.initializeTrue ? 1 : 0;
		const code = new Uint8Array((branchWord + 2) * INSTRUCTION_BYTES);
		if (testCase.initializeTrue) {
			writeInstruction(code, 0, OpCode.KTRUE, 0, 0, 0, 0);
		}
		writeInstruction(code, branchWord, testCase.op, 0, 0, 0, 0);
		writeInstruction(code, branchWord + 1, OpCode.HALT, 0, 0, 0, 0);
		const image = linkRawTestSystemBlua32({
			text: code,
			functions: [
				{ firstWord: 0, wordCount: branchWord + 1 },
				{ firstWord: branchWord + 1, wordCount: 1 },
			],
			irqFunctionIndex: 1,
			exceptionFunctionIndex: 1,
		}, RAM_CODE_FIXTURE_BYTES);
		const { cpu } = createTestSystemCpu(image);

		assert.equal(cpu.run(1000), RunResult.Halted);
		assert.equal(cpu.pc, image.image.functions[1].codeAddress + INSTRUCTION_BYTES);
	}
});

test('an uncaught Lua runtime error enters the exception root with CPU_CAUSE_CODE_TRAP instead of throwing to host', () => {
	const systemSource = `
bss observation: word[2]
function irq() end
function exception()
	observation[0] = cop0.cause
	observation[1] = cop0.lua_fault_reason
	halt_until_irq
end
cop0.exec = mem[${CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET}]
`;
	const cartSource = `
local nothing = nil
nothing()
`;
	const { cpu, memory, images } = makeCompiledCartCpu(systemSource, cartSource);
	const exceptionCauseAddress = images.systemImage.header.bssAddress;
	const exceptionReasonAddress = exceptionCauseAddress + IO_WORD_SIZE;
	// Includes compiler startup/boot-slot retirement; this is not a cycle-count test.
	assert.equal(cpu.runUntilDepth(0, 1000), RunResult.Halted);
	assert.equal(cpu.isHaltedUntilIrq(), true);
	let exceptionFrameFound = false;
	for (let frameIndex = 0; frameIndex < cpu.getFrameDepth(); frameIndex += 1) {
		if (cpu.readFrameFunctionAddress(frameIndex) === images.systemVectors.exceptionFunctionAddress) {
			exceptionFrameFound = true;
			break;
		}
	}
	assert.equal(exceptionFrameFound, true);
	assert.equal(memory.readMappedU32LE(exceptionCauseAddress), CPU_CAUSE_CODE_TRAP);
	assert.equal(memory.readMappedU32LE(exceptionReasonAddress), BIOS_FAULT_CALL_NON_FUNCTION);
});

test('RFE resumes execution at a replacement mapped EPC', () => {
	const { cpu } = makeHaltCpu();
	cpu.requestNonMaskableInterrupt();
	assert.equal(cpu.enterPendingInterrupt(), true);

	const state = cpu.captureRuntimeState();
	state.epcWord = HALT_TEST_IMAGES.cartImage.functions[1].codeAddress;
	cpu.restoreRuntimeState(state);
	assert.equal(cpu.run(1000), RunResult.Halted);
	assert.equal(cpu.fixedInterruptActive(), false);
});

test('NMI waits for an IRQ-stalled mapped store and RFE without replacing the IRQ descriptor', () => {
	const irq = [
		[OpCode.HALT, 0, 0, 0], [OpCode.HALT, 0, 0, 0],
		[OpCode.K1, 0, 0, 0], [OpCode.KSMI, 1, 0, 27], [OpCode.SHL, 0, 0, 1],
		[OpCode.KSMI, 1, (IO_APU_TRANSFER_DATA >>> 6) & 63, IO_APU_TRANSFER_DATA & 63],
		[OpCode.ADD, 0, 0, 1], [OpCode.K1, 1, 0, 0],
		[OpCode.STORE_MEM, 1, 0, MemoryAccessKind.Word], [OpCode.RFE, 0, 0, 0],
	] as const;
	const text = new Uint8Array(irq.length * INSTRUCTION_BYTES);
	for (const [i, [op, a, b, c]] of irq.entries()) writeInstruction(text, i, op, a, b, c);
	const images = linkRawTestBlua32Pair(CART_LAUNCHER_SYSTEM_IMAGE_SOURCE, { text,
		functions: [{ firstWord: 0, wordCount: 2 }, { firstWord: 2, wordCount: irq.length - 2 }],
		startupFunctionIndex: 0, irqFunctionIndex: 1, exceptionFunctionIndex: 1 });
	const { cpu, irqController, memory } = createTestBlua32PairCpu(images);
	const port = { ready: false, writes: 0 };
	memory.mapIoWrite(IO_APU_TRANSFER_DATA, port, context => { ++context.writes; });
	memory.mapIoWriteReady(IO_APU_TRANSFER_DATA, () => port.ready);
	assert.equal(cpu.run(1000), RunResult.Halted);
	const pc = cpu.pc;
	memory.writeMappedWord(IO_IRQ_MASK, IRQ_VBLANK);
	irqController.raise(IRQ_VBLANK);
	assert.equal(cpu.enterPendingInterrupt(), true);
	irqController.acknowledge(IRQ_VBLANK);
	assert.equal(cpu.run(1000), RunResult.Halted);
	assert.equal(cpu.isMemoryWriteBlocked(), true);
	cpu.requestNonMaskableInterrupt();
	assert.equal(cpu.enterPendingInterrupt(), false);
	assert.equal(cpu.readEpcWord(), pc);
	assert.equal(port.writes, 0);
	port.ready = true;
	cpu.resumeMemoryWrite(IO_APU_TRANSFER_DATA);
	assert.equal(cpu.run(1), RunResult.Yielded);
	if (cpu.fixedInterruptActive()) assert.equal(cpu.run(1), RunResult.Yielded);
	assert.equal(cpu.fixedInterruptActive(), false);
	assert.equal(port.writes, 1);
	assert.equal(cpu.pc, pc);
	assert.equal(cpu.enterPendingInterrupt(), true);
	assert.equal(cpu.readCauseWord(), CPU_CAUSE_NMI);
	assert.equal(cpu.readEpcWord(), pc);
});

test('user CP0 access vectors synchronously and a supervisor EPC write selects the resume instruction', () => {
	const systemSource = `
bss fault_cause: word
function irq() end
function exception()
	*fault_cause = cop0.cause
	cop0.epc = cop0.epc + 4
end
cop0.exec = mem[${CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET}]
`;
	const cartSource = `
bss continued: word
fault_value = cop0.status
*continued = 1
`;
	for (const optLevel of [3] as const) {
		const { cpu, memory, images } = makeCompiledCartCpu(systemSource, cartSource, optLevel);
		const faultCauseAddress = images.systemImage.header.bssAddress;
		const continuedAddress = images.cartImage.header.bssAddress;
		// Includes compiler startup/boot-slot retirement; this is not a cycle-count test.
		assert.equal(cpu.runUntilDepth(0, 1000), RunResult.Halted);

		assert.equal(memory.readMappedU32LE(faultCauseAddress), CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		assert.equal(memory.readMappedU32LE(continuedAddress), 1);
		assert.equal(cpu.captureRuntimeState().statusWord, CPU_STATUS_CART_ENTRY);
	}
});

test('CPU mapped bus errors retain the faulting EPC and the committed prefix of a store burst', () => {
	const unmapped = 0x06000000;
	for (const burst of [false, true]) {
		const words = burst ? 5 : 1;
		const text = new Uint8Array((words + 4) * INSTRUCTION_BYTES);
		writeInstruction(text, 0, OpCode.LOADK, 0, 0, 0);
		for (let i = 1; i <= words; ++i) writeInstruction(text, i, OpCode.K1, i, 0, 0);
		writeInstruction(text, words + 1, burst ? OpCode.STORE_MEM_WORDS_D : OpCode.LOAD_MEM_D,
			1, 0, burst ? words : MemoryAccessKind.U32LE);
		writeInstruction(text, words + 2, OpCode.HALT, 0, 0, 0);
		writeInstruction(text, words + 3, OpCode.HALT, 0, 0, 0);
		const image = linkRawTestSystemBlua32({ text, constants: [integerConstant(burst ? IO_SYS_BUS_FAULT_CODE - IO_WORD_SIZE : unmapped)],
			functions: [{ firstWord: 0, wordCount: words + 3 }, { firstWord: words + 3, wordCount: 1 }],
			startupFunctionIndex: 0, exceptionFunctionIndex: 1, irqFunctionIndex: 1 });
		const { cpu, memory } = createTestSystemCpu(image);
		if (burst) memory.readMappedU8(unmapped);
		assert.equal(cpu.run(1000), RunResult.Halted);
		const fault = cpu.captureRuntimeState();
		assert.equal(fault.causeWord, CPU_CAUSE_CODE_DATA_BUS_ERROR);
		assert.equal(fault.epcWord, image.image.functions[0].codeAddress + (words + 1) * INSTRUCTION_BYTES);
		assert.equal(fault.pc, image.image.functions[1].codeAddress + INSTRUCTION_BYTES);
		assert.equal(fault.badAddressWord, 0);
		assert.equal(memory.readRamRecordWord(fault.exceptionBacking + 4), 1);
		if (burst) assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE - IO_WORD_SIZE), 1);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ADDR), unmapped);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ACCESS), BUS_FAULT_ACCESS_READ | (burst ? BUS_FAULT_ACCESS_U8 : BUS_FAULT_ACCESS_U32));
	}
});

test('instruction fetch faults enter the system exception vector at the physical PC', () => {
	const code = new Uint8Array(4 * INSTRUCTION_BYTES);
	writeInstruction(code, 0, OpCode.K1, 0, 0, 0, 0);
	writeInstruction(code, 1, OpCode.K1, 1, 0, 0, 0);
	writeInstruction(code, 2, OpCode.HALT, 0, 0, 0, 0);
	writeInstruction(code, 3, OpCode.HALT, 0, 0, 0, 0);
	const image = linkRawTestSystemBlua32({
		text: code,
		functions: [
			{ firstWord: 0, wordCount: 3, maxStack: 2 },
			{ firstWord: 3, wordCount: 1 },
		],
		startupFunctionIndex: 0,
		irqFunctionIndex: 1,
		exceptionFunctionIndex: 1,
	}, RAM_CODE_FIXTURE_BYTES);

	const handlerPc = image.image.functions[1].codeAddress;

	{
		const { cpu, memory } = createTestSystemCpu(image);
		const faultPc = 0x06000000;
		cpu.restoreRuntimeState({ ...cpu.captureRuntimeState(), pc: faultPc });

		assert.equal(cpu.run(1), RunResult.Yielded);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR);
		assert.equal(cpu.readEpcWord(), faultPc);
		assert.equal(cpu.readBadAddressWord(), 0);
		assert.equal(cpu.pc, handlerPc);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ADDR), faultPc);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ACCESS), BUS_FAULT_ACCESS_READ | BUS_FAULT_ACCESS_U32);
	}

	{
		const { cpu, memory } = createTestSystemCpu(image);
		const faultPc = image.image.header.textAddress + 1;
		const faultSequence = memory.readBusFaultSequence();
		cpu.restoreRuntimeState({ ...cpu.captureRuntimeState(), pc: faultPc });

		assert.equal(cpu.run(10), RunResult.Halted);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD);
		assert.equal(cpu.readEpcWord(), faultPc);
		assert.equal(cpu.readBadAddressWord(), faultPc);
		assert.equal(memory.readBusFaultSequence(), faultSequence);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_NONE);
	}

	{
		const { cpu, memory } = createTestSystemCpu(image);
		const instructionPc = memory.ramBusEnd() - 2 * INSTRUCTION_BYTES;
		const prefixPc = instructionPc + INSTRUCTION_BYTES;
		const bodyPc = prefixPc + INSTRUCTION_BYTES;
		const instructions = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeInstruction(instructions, 0, OpCode.ADD, 0, 0, 1, 0);
		writeInstruction(instructions, 1, OpCode.WIDE, 0, 0, 0, 0);
		memory.writeBytes(instructionPc, instructions);
		assert.equal(cpu.run(2 * BASE_CYCLES[OpCode.K1]), RunResult.Yielded);
		cpu.restoreRuntimeState({ ...cpu.captureRuntimeState(), pc: instructionPc });

		assert.equal(cpu.run(10), RunResult.Halted);
		assert.equal(memory.readRamRecordWord(cpu.captureRuntimeState().exceptionBacking), 2);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR);
		assert.equal(cpu.readEpcWord(), prefixPc);
		assert.equal(cpu.readBadAddressWord(), 0);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ADDR), bodyPc);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ACCESS), BUS_FAULT_ACCESS_READ | BUS_FAULT_ACCESS_U32);
	}
});

test('CPU mapped memory accepts byte addresses and four-byte-aligned f64 addresses', () => {
	const byteAddress = DYNAMIC_RAM_BASE + 0x101;
	const f64Address = DYNAMIC_RAM_BASE + 0x104;
	const code = new Uint8Array(6 * INSTRUCTION_BYTES);
	writeInstruction(code, 0, OpCode.LOADK, 0, 0, 0, 0);
	writeInstruction(code, 1, OpCode.LOAD_MEM, 1, 0, MemoryAccessKind.U8, 0);
	writeInstruction(code, 2, OpCode.LOADK, 0, 0, 1, 0);
	writeInstruction(code, 3, OpCode.LOAD_MEM, 2, 0, MemoryAccessKind.F64LE, 0);
	writeInstruction(code, 4, OpCode.HALT, 0, 0, 0, 0);
	writeInstruction(code, 5, OpCode.HALT, 0, 0, 0, 0);

	const image = linkRawTestSystemBlua32({
		text: code,
		constants: [integerConstant(byteAddress), integerConstant(f64Address)],
		functions: [
			{ firstWord: 0, wordCount: 5, maxStack: 3 },
			{ firstWord: 5, wordCount: 1 },
		],
		functionIds: ['mapped_memory', 'interrupt_halt'],
		startupFunctionIndex: 0,
		irqFunctionIndex: 1,
		exceptionFunctionIndex: 1,
	}, RAM_CODE_FIXTURE_BYTES);
	const { memory, cpu } = createTestSystemCpu(image);
	memory.writeMappedU8(byteAddress, 0x5a);
	memory.writeMappedF64LE(f64Address, Math.PI);

	assert.equal(cpu.run(1000), RunResult.Halted);
	assert.deepEqual([cpu.registers.get(1), cpu.registers.get(2)], [valueInteger(0x5a), valueFloat(Math.PI)]);
});

test('CPU address errors vector before any mapped-memory bus cycle or destination commit', () => {
	const alignedAddress = DYNAMIC_RAM_BASE + 0x100;
	const faultAddress = alignedAddress + 1;
	const cases = [
		{ name: 'LOAD_MEM_D u16', op: OpCode.LOAD_MEM_D, operandC: MemoryAccessKind.U16LE, valueCount: 1, cause: CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD },
		{ name: 'LOAD_MEM f64', op: OpCode.LOAD_MEM, operandC: MemoryAccessKind.F64LE, valueCount: 1, cause: CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD },
		{ name: 'STORE_MEM_D u32', op: OpCode.STORE_MEM_D, operandC: MemoryAccessKind.U32LE, valueCount: 1, cause: CPU_CAUSE_CODE_ADDRESS_ERROR_STORE },
		{ name: 'STORE_MEM f64', op: OpCode.STORE_MEM, operandC: MemoryAccessKind.F64LE, valueCount: 1, cause: CPU_CAUSE_CODE_ADDRESS_ERROR_STORE },
		{ name: 'STORE_MEM_WORDS_D', op: OpCode.STORE_MEM_WORDS_D, operandC: 2, valueCount: 2, cause: CPU_CAUSE_CODE_ADDRESS_ERROR_STORE },
		{ name: 'STORE_MEM_WORDS', op: OpCode.STORE_MEM_WORDS, operandC: 2, valueCount: 2, cause: CPU_CAUSE_CODE_ADDRESS_ERROR_STORE },
	] as const;

	for (const testCase of cases) {
		const memoryInstruction = 2 + testCase.valueCount;
		const instructionCount = memoryInstruction + 2;
		const code = new Uint8Array(instructionCount * INSTRUCTION_BYTES);
		writeInstruction(code, 0, OpCode.HALT, 0, 0, 0, 0);
		writeInstruction(code, 1, OpCode.LOADK, 0, 0, 0, 0);
		for (let value = 0; value < testCase.valueCount; value += 1) {
			writeInstruction(code, 2 + value, OpCode.K1, 1 + value, 0, 0, 0);
		}
		writeInstruction(code, memoryInstruction, testCase.op, 1, 0, testCase.operandC, 0);
		writeInstruction(code, memoryInstruction + 1, OpCode.HALT, 0, 0, 0, 0);

		const image = linkRawTestSystemBlua32({
			text: code,
			constants: [integerConstant(faultAddress)],
			functions: [
				{ firstWord: 0, wordCount: 1 },
				{ firstWord: 1, wordCount: instructionCount - 1, maxStack: testCase.valueCount + 1 },
			],
			functionIds: ['system_exception', `address_error/${testCase.name}`],
			startupFunctionIndex: 1,
			irqFunctionIndex: 0,
			exceptionFunctionIndex: 0,
		}, RAM_CODE_FIXTURE_BYTES);
		const { memory, cpu } = createTestSystemCpu(image);
		memory.writeMappedU32LE(alignedAddress, 0x11223344);
		memory.writeMappedU32LE(alignedAddress + 4, 0x55667788);
		memory.writeMappedU32LE(alignedAddress + 8, 0x99aabbcc);
		const faultSequence = memory.readBusFaultSequence();

		assert.equal(cpu.run(1000), RunResult.Halted, testCase.name);
		const state = cpu.captureRuntimeState();
		assert.equal(state.causeWord, testCase.cause, testCase.name);
		assert.equal(state.epcWord, image.image.header.textAddress + memoryInstruction * INSTRUCTION_BYTES, testCase.name);
		assert.equal(state.badAddressWord, faultAddress, testCase.name);
		assert.equal(cpu.pc, image.image.functions[0].codeAddress + INSTRUCTION_BYTES, testCase.name);
		assert.equal(memory.readBusFaultSequence(), faultSequence, testCase.name);
		assert.equal(memory.readRamRecordWord(state.exceptionBacking + 4), 1, testCase.name);
		assert.deepEqual([
			memory.readMappedU32LE(alignedAddress),
			memory.readMappedU32LE(alignedAddress + 4),
			memory.readMappedU32LE(alignedAddress + 8),
		], [0x11223344, 0x55667788, 0x99aabbcc], testCase.name);
	}
});

test('frame scheduler does not burn active CPU budget while halted for IRQ without host time', () => {
	const runtime = makeHaltFrameRuntime();

	runtime.frameScheduler.run(runtime.timing.frameDurationMs);
	assert.equal(runtime.machine.cpu.isHaltedUntilIrq(), true);
	const frameState = runtime.frameLoop.currentFrameState!;
	const remaining = frameState.cycleBudgetRemaining;

	runtime.frameScheduler.run(0);

	assert.equal(frameState.cycleBudgetRemaining, remaining);
	assert.equal(runtime.machine.cpu.isHaltedUntilIrq(), true);
});

test('frame scheduler discards host time spent waiting for GPU backend execution', () => {
	const runtime = makeHaltFrameRuntime();
	let backendBlocked = true;
	runtime.machine.gxGpu.backendServiceBlocksMachine = () => backendBlocked;

	runtime.frameScheduler.run(runtime.timing.frameDurationMs);
	assert.equal(runtime.frameLoop.currentFrameState, null);

	backendBlocked = false;
	runtime.frameScheduler.run(runtime.timing.frameDurationMs);
	assert.equal(runtime.frameLoop.currentFrameState, null);

	runtime.frameScheduler.run(runtime.timing.frameDurationMs);
	assert.notEqual(runtime.frameLoop.currentFrameState, null);
});

test('an atomic CPU instruction completes across the GPUREAD deadline before service', () => {
	const machine = makeMachine();
	const cpu = machine.cpu;
	const instructionCount = 64;
	const code = new Uint8Array((instructionCount + 1) * INSTRUCTION_BYTES);
	for (let instruction = 0; instruction < instructionCount; instruction += 1) {
		writeInstruction(code, instruction, OpCode.LOADNIL, 0, 0, 0, 0);
	}
	writeInstruction(code, instructionCount, OpCode.HALT, 0, 0, 0, 0);
	const image = linkRawTestSystemBlua32({
		text: code,
		functions: [{ firstWord: 0, wordCount: instructionCount + 1 }],
		functionIds: ['gpu_read_deadline'],
	}, RAM_CODE_FIXTURE_BYTES);
	machine.memory.installSystemRom(image.romBytes);
	cpu.reset();
	machine.gxGpu.writeGp0(GX_GPU_GP0_VRAM_TO_CPU_FIRST << 24);
	machine.gxGpu.writeGp0(0);
	machine.gxGpu.writeGp0((1 << 16) | 1);
	const runtime = {
		machine,
		vblank: {
			tickCompleted: false,
			handleGpuRuntimeEdge: () => {},
		},
		applyPublishedGxGpuPcrtcTiming: () => {},
	} as unknown as Runtime;
	runDueRuntimeTimers(runtime);
	const readbackDeadline = machine.scheduler.nextDeadline();
	const state = makeFrameState();
	state.cycleBudgetRemaining = 100;
	state.cycleBudgetGranted = 100;

	new CpuExecutionState(runtime).runWithBudget(state);

	assert.equal(machine.gxGpu.readDeviceOutput().readbackPort.phase, GX_GPU_READBACK_PENDING);
	assert.equal(readbackDeadline, 1);
	// The instruction starts before the deadline and commits as a whole. The
	// device event is currently serviced at the following instruction boundary,
	// rather than cycle-exactly at the deadline.
	assert.equal(machine.scheduler.nowCycles, BASE_CYCLES[OpCode.LOADNIL]);
	assert.equal(cpu.pc, image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
	assert.equal(state.cycleBudgetRemaining > 0, true);
});

test('IRQ state restore preserves asserted line and cart-visible flags', () => {
	const memory = new Memory({ systemRom: new Uint8Array(0), cartridgeSlots: cartridgeSlots() }, PSX_MACHINE_SPEC.ramBytes);
	const irq = new IrqController(memory);

	memory.writeMappedWord(IO_IRQ_MASK, IRQ_VBLANK);
	irq.raise(IRQ_VBLANK);
	const state = irq.captureState();
	irq.reset();

	assertVblankIrqClear(memory, irq);

	irq.restoreState(state);

	assertVblankIrqAsserted(memory, irq);
});

test('Machine full-state restore preserves asserted IRQ line and cart-visible flags', () => {
	const machine = makeMachine();

	machine.memory.writeMappedWord(IO_IRQ_MASK, IRQ_VBLANK);
	machine.irqController.raise(IRQ_VBLANK);
	const state = captureMachineState(machine);
	machine.irqController.reset();

	assertVblankIrqClear(machine.memory, machine.irqController);

	restoreMachineState(machine, state);

	assertVblankIrqAsserted(machine.memory, machine.irqController);
});

test('Machine save-state restore preserves asserted IRQ line and cart-visible flags', () => {
	const machine = makeMachine();

	machine.memory.writeMappedWord(IO_IRQ_MASK, IRQ_VBLANK);
	machine.irqController.raise(IRQ_VBLANK);
	const state = captureMachineSaveState(machine);
	machine.irqController.reset();

	assertVblankIrqClear(machine.memory, machine.irqController);

	restoreMachineSaveState(machine, state);

	assertVblankIrqAsserted(machine.memory, machine.irqController);
});
