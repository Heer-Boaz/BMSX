import { cartridgeCard } from '../helpers/cartridge';
import { GX_GPU_GP0_VRAM_TO_CPU_FIRST } from 'bmsx-spec/gx/gp0';
import { GX_GPU_STATUS_READY_TO_SEND_VRAM } from 'bmsx-machine/machine/devices/gx/gpu';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	IO_SYS_CONTROL,
	IO_SYS_CYCLES_PER_FRAME,
	IO_SYS_FRAME_MS_Q16,
	IO_SYS_PRINT_CHAR,
	IO_SYS_PRINT_FLUSH,
	IO_SYS_STATUS,
	IO_SYS_SUPERVISOR_FAULT_SEQUENCE,
	IO_SYS_TIME_MS,
	SYS_CONTROL_RESET,
	SYS_CONTROL_SUPERVISOR_ENTER,
	SYS_CONTROL_SUPERVISOR_FAULT,
	SYS_CONTROL_SUPERVISOR_FAULT_PUBLISH,
	SYS_CONTROL_SUPERVISOR_LEAVE,
	SYS_PRINT_BUFFER_BYTES,
	SYS_STATUS_SUPERVISOR_ACTIVE,
	SYS_STATUS_SUPERVISOR_EXIT_REQUESTED,
	SYS_STATUS_SUPERVISOR_RESUMABLE,
} from 'bmsx-spec/bmsx/io';
import { Machine } from 'bmsx-machine/machine/machine';
import { SYSTEM_SUPERVISOR_PHASE_ENTRY_VECTOR } from 'bmsx-machine/machine/devices/system/controller';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import {
	GX_GPU_PCRTC_SMODE1_HIGH,
	GX_GPU_PCRTC_SMODE1_LOW,
	GX_GPU_PCRTC_SMODE1_SINT,
	GX_GPU_PCRTC_SYNCH1_HIGH,
	GX_GPU_PCRTC_SYNCH1_LOW,
	GX_GPU_PCRTC_SYNCH2_LOW,
	GX_GPU_PCRTC_SYNCV_HIGH,
	GX_GPU_PCRTC_SYNCV_LOW,
	gxGpuPcrtcRegisterAddress,
} from 'bmsx-spec/gx/pcrtc';
import { BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET } from 'bmsx-spec/bmsx/rom_header';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { COP0_EXEC } from 'bmsx-spec/blua32/cop0';
import { INSTRUCTION_BYTES } from 'bmsx-spec/blua32/instruction_format';
import { LUA_BOOT_PRIMITIVES } from 'bmsx-spec/blua32/builtin';
import { Memory } from 'bmsx-machine/machine/memory/memory';
import { CART_ROM_BASE } from 'bmsx-spec/bmsx/memory_map';
import type { InputControllerInputSource } from 'bmsx-machine/machine/devices/input/contracts';
import { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';
import { applyRuntimeSaveState, captureRuntimeSaveState } from 'bmsx-machine/machine/runtime/save_state';
import { decodeRuntimeSaveState, encodeRuntimeSaveState } from 'bmsx-machine/machine/runtime/save_state/codec';
import { linkRawTestBlua32Pair, type TestBlua32Source, writeABC, writeAD, writeAJ } from '../helpers/blua32';

import { Bc } from 'bmsx-spec/blua32/bytecode';
class SystemResetInputSource implements InputControllerInputSource {
	public sampleInputControllerSnapshot(): void {
	}

	public supervisorRequestLineHigh(): boolean {
		return false;
	}

	public applyInputControllerVibrationEffect(): void {
	}
}

const CART_CLOSURE_GLOBAL_NAME = 'selected_cart_closure';
const CART_CLOSURE_RESULT_GLOBAL_NAME = 'selected_cart_closure_result';

function createSystemResetRuntime(systemRom: Uint8Array, cartRom: Uint8Array): Runtime {
	return new Runtime({
		systemRomBytes: systemRom,
		cartridge: cartridgeCard(cartRom),
		machineModel: {
			...PSX_MACHINE_SPEC,
			cpuFreqHz: 5_000_000,
		},
	}, new SystemResetInputSource());
}

function makeExecutionSelectorSystemSource(): TestBlua32Source {
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.KNUM, 0, 0);
	writeABC(text, 1, Bc.LDW, 0, 0, 0);
	writeAD(text, 2, Bc.MTC0, 0, COP0_EXEC);
	writeAD(text, 3, Bc.RET0, 0, 1);
	writeAD(text, 4, Bc.RFE, 0, 0);
	return {
		text,
		functions: [
			{ firstWord: 0, wordCount: 4 },
			{ firstWord: 4, wordCount: 1 },
		],
		constants: [integerConstant(CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET)],
		irqFunctionIndex: 1,
		exceptionFunctionIndex: 0,
		systemGlobalNames: LUA_BOOT_PRIMITIVES.map((primitive) => primitive.name),
	};
}

function makeClosureCartSource(value: number, path: string, programEntry: boolean): TestBlua32Source {
	const text = new Uint8Array(9 * INSTRUCTION_BYTES);
	const range = {
		path,
		start: { line: 1, column: 1 },
		end: { line: 1, column: 2 },
	};
	writeAD(text, 0, Bc.FNEW, 0, 0);
	writeAD(text, 1, Bc.SETGL, 0, 0);
	writeABC(text, 2, Bc.CALL, 0, 2, 1);
	writeAD(text, 3, Bc.SETGL, 0, 1);
	writeAD(text, 4, Bc.HALT, 0, 0);
	writeAJ(text, 5, Bc.JMP, 0, -2);
	writeAD(text, 6, Bc.KNUM, 0, 0);
	writeAD(text, 7, Bc.RET1, 0, 2);
	writeAD(text, 8, Bc.RFE, 0, 0);
	return {
		text,
		functions: [
			{ firstWord: 0, wordCount: 6 },
			{ firstWord: 6, wordCount: 2, programEntry },
			{ firstWord: 8, wordCount: 1 },
		],
		constants: [integerConstant(value)],
		closureRelocations: [{ wordIndex: 0, functionIndex: 1 }],
		globalNames: [
			CART_CLOSURE_GLOBAL_NAME,
			CART_CLOSURE_RESULT_GLOBAL_NAME,
		],
		debugRanges: [range, range, range, range, range, range, range, range, range],
		irqFunctionIndex: 2,
		exceptionFunctionIndex: 2,
	};
}

test('system control reset command is write-only, self-clearing, and save-state visible', () => {
	const memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	const machine = new Machine(memory, new SystemResetInputSource(), PSX_MACHINE_SPEC);
	machine.resetDevices();
	const controller = machine.systemController;

	memory.writeMappedU32LE(IO_SYS_CONTROL, SYS_CONTROL_RESET);
	assert.equal(memory.readIoU32(IO_SYS_CONTROL), 0);
	assert.equal(controller.captureState().resetRequested, true);

	const state = controller.captureState();
	controller.reset();
	controller.restoreState(state);
	assert.equal(controller.takeResetRequest(), true);
	assert.equal(controller.takeResetRequest(), false);
});

test('supervisor fault capture is published only at the firmware presentation boundary', () => {
	const images = linkRawTestBlua32Pair(
		makeExecutionSelectorSystemSource(),
		makeClosureCartSource(1, 'fault_publication_cart.lua', true),
	);
	const runtime = createSystemResetRuntime(images.systemRomBytes, images.cartRomBytes);
	runtime.boot();
	const memory = runtime.machine.memory;

	memory.writeMappedU32LE(IO_SYS_CONTROL, SYS_CONTROL_SUPERVISOR_FAULT);
	assert.equal(memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_SEQUENCE), 0);
	memory.writeMappedU32LE(IO_SYS_CONTROL, SYS_CONTROL_SUPERVISOR_FAULT_PUBLISH);
	assert.equal(memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_SEQUENCE), 1);
});

test('a read-only GP0(C0) waits at the current rendering cursor without committing a frame', () => {
	const images = linkRawTestBlua32Pair(makeExecutionSelectorSystemSource(), makeClosureCartSource(1, 'read_only.lua', true));
	const runtime = createSystemResetRuntime(images.systemRomBytes, images.cartRomBytes);
	runtime.boot();
	const { gxGpu: gpu, scheduler } = runtime.machine;
	const video = new HeadlessGPUBackend(runtime.model.gxGpuVramBytes);
	gpu.presentReadyFrameOnVblankEdge();
	gpu.retirePresentedCommands();
	const { vram, commandBuffer } = gpu.readDeviceOutput();
	const first = (vram[0] | vram[1] << 16) >>> 0;
	const now = scheduler.nowCycles;
	for (const word of [0xc0000000, 0, 0x00010001]) gpu.writeGp0(word);
	assert.equal(commandBuffer.commandCount, 0);
	assert.equal(commandBuffer.wordCount, 0);
	assert.equal(gpu.captureState().pendingCommandCycles, 1);
	video.captureGxGpuVramCheckpoint(gpu, { slot: 0, bytes: new Uint8Array(runtime.model.gxGpuVramBytes) });
	gpu.presentReadyFrameOnVblankEdge();
	assert.equal(gpu.lastFrameCommitted(), false);
	assert.equal(gpu.backendServicePending(), true);
	video.executeGxGpuReadback(gpu);
	assert.equal(gpu.backendServicePending(), false);
	assert.equal(scheduler.nowCycles, now);
	assert.equal(gpu.captureState().pendingCommandCycles, 1);
	assert.equal(gpu.readGp0(), first);
	gpu.presentReadyFrameOnVblankEdge();
	assert.equal(gpu.lastFrameCommitted(), false);
});

test('a pending GPUREAD can be saved, captured or aborted without losing previous writes', () => {
	const images = linkRawTestBlua32Pair(makeExecutionSelectorSystemSource(), makeClosureCartSource(1, 'pending_read.lua', true));
	const runtime = createSystemResetRuntime(images.systemRomBytes, images.cartRomBytes);
	runtime.boot();
	const { gxGpu: gpu, scheduler, memory } = runtime.machine;
	const video = new HeadlessGPUBackend(runtime.model.gxGpuVramBytes);
	for (const word of [0xa0000000, 0, 0x00010002, 0x1234abcd, 0xc0000000, 0, 0x00010002]) gpu.writeGp0(word);
	const deadline = scheduler.nowCycles + gpu.captureState().pendingCommandCycles;
	scheduler.advanceTo(deadline);
	gpu.onService(deadline);
	assert.equal(gpu.backendServicePending(), true);
	assert.equal(gpu.readDeviceOutput().commandBuffer.commandCount, 1);
	const save = encodeRuntimeSaveState(captureRuntimeSaveState(runtime));
	video.captureGxGpuVramSnapshot(gpu);
	assert.equal(gpu.readDeviceOutput().commandBuffer.commandCount, 0);
	assert.equal(gpu.backendServicePending(), true);
	video.executeGxGpuReadback(gpu);
	assert.equal(gpu.readGp0(), 0x1234abcd);
	applyRuntimeSaveState(runtime, decodeRuntimeSaveState(save, memory.ramByteCount(), runtime.model.gxGpuVramBytes));
	assert.equal(gpu.backendServicePending(), true);
	gpu.writeGp1(0x01000000);
	assert.equal(gpu.backendServicePending(), false);
	assert.equal(gpu.readDeviceOutput().commandBuffer.commandCount, 1);
	video.captureGxGpuVramSnapshot(gpu);
	assert.equal(gpu.readDeviceOutput().vram[0], 0xabcd);
	assert.equal(gpu.readDeviceOutput().vram[1], 0x1234);
});

test('an unread GPUREAD continues from VRAM after the supervisor leaves, also across a save state', () => {
	const images = linkRawTestBlua32Pair(makeExecutionSelectorSystemSource(), makeClosureCartSource(1, 'readback_fault.lua', true));
	const runtime = createSystemResetRuntime(images.systemRomBytes, images.cartRomBytes);
	runtime.boot();
	const machine = runtime.machine;
	const gpu = machine.gxGpu;
	const memory = machine.memory;
	const video = new HeadlessGPUBackend(runtime.model.gxGpuVramBytes);
	const vram = gpu.readDeviceOutput().vram;
	const first = (vram[0] | vram[1] << 16) >>> 0;
	const acrossRows = (vram[2] | vram[1024] << 16) >>> 0;
	const last = (vram[1025] | vram[1026] << 16) >>> 0;
	gpu.writeGp0(GX_GPU_GP0_VRAM_TO_CPU_FIRST << 24);
	gpu.writeGp0(0);
	gpu.writeGp0((2 << 16) | 3);
	const readbackDeadline = machine.scheduler.nowCycles + gpu.captureState().pendingCommandCycles;
	machine.scheduler.advanceTo(readbackDeadline);
	gpu.onService(readbackDeadline);
	video.executeGxGpuReadback(gpu);
	assert.equal(machine.scheduler.nowCycles, readbackDeadline);
	assert.equal(gpu.readStatus() & GX_GPU_STATUS_READY_TO_SEND_VRAM, GX_GPU_STATUS_READY_TO_SEND_VRAM);
	assert.equal(gpu.readGp0(), first);
	memory.writeMappedU32LE(IO_SYS_CONTROL, SYS_CONTROL_SUPERVISOR_FAULT);
	assert.equal(machine.systemController.cpuHeld(), true);
	machine.systemController.onService();
	assert.equal(machine.systemController.cpuHeld(), false);
	assert.notEqual(memory.readMappedU32LE(IO_SYS_STATUS) & SYS_STATUS_SUPERVISOR_ACTIVE, 0);
	assert.equal(gpu.readStatus() & GX_GPU_STATUS_READY_TO_SEND_VRAM, 0);
	applyRuntimeSaveState(runtime, decodeRuntimeSaveState(
		encodeRuntimeSaveState(captureRuntimeSaveState(runtime)),
		memory.ramByteCount(), vram.byteLength,
	));
	memory.writeMappedU32LE(IO_SYS_CONTROL, SYS_CONTROL_SUPERVISOR_LEAVE);
	machine.systemController.onService();
	assert.equal(machine.systemController.supervisorContextActive(), false);
	video.executeGxGpuReadback(gpu);
	assert.equal(gpu.readGp0(), acrossRows);
	assert.equal(gpu.readGp0(), last);
	assert.equal(gpu.readGp0(), last);
	assert.equal(gpu.readStatus() & GX_GPU_STATUS_READY_TO_SEND_VRAM, 0);
});

test('a save during GPUREAD does not replay the drawing that supplied its pixels', () => {
	const images = linkRawTestBlua32Pair(makeExecutionSelectorSystemSource(), makeClosureCartSource(1, 'readback_draw.lua', true));
	const runtime = createSystemResetRuntime(images.systemRomBytes, images.cartRomBytes);
	runtime.boot();
	const { gxGpu: gpu, scheduler } = runtime.machine;
	const video = new HeadlessGPUBackend(runtime.model.gxGpuVramBytes);
	gpu.replaceVramSnapshotBytes(new Uint8Array(runtime.model.gxGpuVramBytes));
	// Add two red levels at (2, 0), then read a three-pixel row.
	for (const word of [0xe3000000, 0xe400fc3f, 0xe1000420, 0x6a000010, 2, 0xc0000000, 0, 0x00010003]) gpu.writeGp0(word);
	const deadline = scheduler.nowCycles + gpu.captureState().pendingCommandCycles;
	scheduler.advanceTo(deadline);
	gpu.onService(deadline);
	video.executeGxGpuReadback(gpu);
	assert.equal(gpu.readGp0(), 0);
	const save = captureRuntimeSaveState(runtime);
	assert.equal(gpu.readGp0(), 2);
	applyRuntimeSaveState(runtime, save);
	video.executeGxGpuReadback(gpu);
	assert.equal(gpu.readGp0(), 2);
	assert.equal(gpu.readStatus() & GX_GPU_STATUS_READY_TO_SEND_VRAM, 0);
});

test('a nested supervisor fault preserves the latched exit request', () => {
	const images = linkRawTestBlua32Pair(
		makeExecutionSelectorSystemSource(),
		makeClosureCartSource(1, 'nested_fault_cart.lua', true),
	);
	const runtime = createSystemResetRuntime(images.systemRomBytes, images.cartRomBytes);
	runtime.boot();
	const machine = runtime.machine;
	const memory = machine.memory;
	machine.systemController.requestSupervisorLineEdge();
	for (let serviceCount = 0;
		serviceCount < 16
			&& machine.systemController.captureState().supervisorPhase
				!== SYSTEM_SUPERVISOR_PHASE_ENTRY_VECTOR;
		serviceCount += 1) {
		const deadline = machine.scheduler.nextDeadline();
		assert.notEqual(deadline, Number.MAX_SAFE_INTEGER);
		machine.scheduler.advanceTo(deadline);
		while (machine.scheduler.hasDueTimer()) {
			machine.runDeviceService(machine.scheduler.popDueTimer());
		}
	}
	assert.equal(
		machine.systemController.captureState().supervisorPhase,
		SYSTEM_SUPERVISOR_PHASE_ENTRY_VECTOR,
	);
	assert.equal(machine.cpu.enterPendingInterrupt(), true);
	memory.writeMappedU32LE(IO_SYS_CONTROL, SYS_CONTROL_SUPERVISOR_ENTER);
	machine.systemController.requestSupervisorLineEdge();
	assert.equal(
		memory.readMappedU32LE(IO_SYS_STATUS),
		SYS_STATUS_SUPERVISOR_ACTIVE
			| SYS_STATUS_SUPERVISOR_EXIT_REQUESTED
			| SYS_STATUS_SUPERVISOR_RESUMABLE,
	);

	memory.writeMappedU32LE(IO_SYS_CONTROL, SYS_CONTROL_SUPERVISOR_FAULT);

	assert.equal(
		memory.readMappedU32LE(IO_SYS_STATUS),
		SYS_STATUS_SUPERVISOR_ACTIVE
			| SYS_STATUS_SUPERVISOR_EXIT_REQUESTED
			| SYS_STATUS_SUPERVISOR_RESUMABLE,
	);
	assert.equal(machine.systemController.supervisorContextActive(), true);
	memory.writeMappedU32LE(IO_SYS_CONTROL, SYS_CONTROL_SUPERVISOR_LEAVE);
	assert.equal(machine.systemController.supervisorContextActive(), true);
	for (let serviceCount = 0;
		serviceCount < 16 && machine.systemController.supervisorContextActive();
		serviceCount += 1) {
		const deadline = machine.scheduler.nextDeadline();
		assert.notEqual(deadline, Number.MAX_SAFE_INTEGER);
		machine.scheduler.advanceTo(deadline);
		while (machine.scheduler.hasDueTimer()) {
			machine.runDeviceService(machine.scheduler.popDueTimer());
		}
	}
	assert.equal(machine.systemController.supervisorContextActive(), false);
});

test('system timing registers consume scheduler and PCRTC device state without Runtime mappings', () => {
	const memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	const machine = new Machine(memory, new SystemResetInputSource(), PSX_MACHINE_SPEC);
	machine.resetDevices();
	machine.scheduler.setNowCycles(PSX_MACHINE_SPEC.cpuFreqHz);
	assert.equal(memory.readMappedWord(IO_SYS_TIME_MS), 1000);
	machine.scheduler.setNowCycles(0);
	machine.refreshDeviceTimings({
		cpuHz: 5_000_000,
		geoWorkUnitsPerSec: PSX_MACHINE_SPEC.geoWorkUnitsPerSec,
	}, machine.scheduler.currentNowCycles());

	assert.equal(memory.readMappedWord(IO_SYS_TIME_MS), 0);
	assert.equal(
		memory.readMappedU32LE(IO_SYS_FRAME_MS_Q16),
		machine.gxGpu.readPcrtcTiming().frameDurationMillisecondsQ16,
	);
	assert.equal(
		memory.readMappedWord(IO_SYS_CYCLES_PER_FRAME),
		machine.gxGpu.readPcrtcTiming().nextVblankCycleBudget,
	);

	machine.scheduler.setNowCycles(12_500_001);
	assert.equal(memory.readMappedWord(IO_SYS_TIME_MS), 2500);
	assert.equal(machine.systemController.elapsedMilliseconds(), 2500.0002);

	const smode1Address = gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_SMODE1_LOW);
	const smode1 = memory.readMappedU32LE(smode1Address);
	memory.writeMappedU32LE(smode1Address, smode1 | GX_GPU_PCRTC_SMODE1_SINT);
	assert.equal(memory.readMappedU32LE(IO_SYS_FRAME_MS_Q16), 0);
	assert.equal(memory.readMappedWord(IO_SYS_CYCLES_PER_FRAME), 0);

	machine.scheduler.setNowCycles(9_000_006_099_639_999);
	assert.equal(memory.readMappedWord(IO_SYS_TIME_MS), 409_922_903);
});

test('system frame period register retains low-u32 Q16 words without wrapping PCRTC pacing', () => {
	const memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	const machine = new Machine(memory, new SystemResetInputSource(), PSX_MACHINE_SPEC);
	machine.resetDevices();
	assert.equal(machine.gxGpu.readPcrtcTiming().frameDurationMillisecondsQ16, 1_317_011);
	assert.equal(memory.readMappedU32LE(IO_SYS_FRAME_MS_Q16), 1_317_011);

	const smode1Address = gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_SMODE1_LOW);
	memory.writeMappedU32LE(smode1Address, 0x00000c0f | GX_GPU_PCRTC_SMODE1_SINT);
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_SMODE1_HIGH), 0x00000010);
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_SYNCH1_LOW), 0x003fffff);
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_SYNCH1_HIGH), 0x07fff800);
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_SYNCH2_LOW), 0x07ffffff);

	for (const vector of [
		{ syncvLow: 0, syncvHigh: 0x00039800, refreshUfpsScaled: 15_277, frameWord: 4_289_847_483 },
		{ syncvLow: 0, syncvHigh: 0x00039c00, refreshUfpsScaled: 15_211, frameWord: 13_493_686 },
		{ syncvLow: 0xffffffff, syncvHigh: 0xffffffff, refreshUfpsScaled: 312, frameWord: 3_892_851_843 },
	]) {
		memory.writeMappedU32LE(smode1Address, 0x00000c0f | GX_GPU_PCRTC_SMODE1_SINT);
		memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_SYNCV_LOW), vector.syncvLow);
		memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_SYNCV_HIGH), vector.syncvHigh);
		memory.writeMappedU32LE(smode1Address, 0x00000c0f);

		const timing = machine.gxGpu.readPcrtcTiming();
		assert.equal(timing.refreshUfpsScaled, vector.refreshUfpsScaled);
		assert.equal(timing.frameDurationMillisecondsQ16, vector.frameWord);
		assert.equal(memory.readMappedU32LE(IO_SYS_FRAME_MS_Q16), vector.frameWord);
		assert.equal(memory.readMappedWord(IO_SYS_FRAME_MS_Q16), vector.frameWord);
		assert.equal(timing.frameDurationMs, 1000 / (vector.refreshUfpsScaled / 1_000_000));
	}

	const timing = machine.gxGpu.readPcrtcTiming();
	assert.equal(timing.halfLineClockNumerator, 3_841_908);
	assert.equal(timing.halfLineClockDenominator, 27_000_000);
	assert.equal(timing.totalHalfLines, 22_516);
	assert.equal(timing.frameDurationMs, 3_205_128.205128205);
	memory.writeMappedU32LE(smode1Address, 0x00000c0f | GX_GPU_PCRTC_SMODE1_SINT);
	assert.equal(timing.frameDurationMillisecondsQ16, 0);
	assert.equal(memory.readMappedU32LE(IO_SYS_FRAME_MS_Q16), 0);
	assert.equal(timing.frameDurationMs, 0);
	memory.writeMappedU32LE(smode1Address, 0x00000c0f);
	assert.equal(timing.frameDurationMillisecondsQ16, 3_892_851_843);
	assert.equal(memory.readMappedU32LE(IO_SYS_FRAME_MS_Q16), 3_892_851_843);

	const saved = machine.gxGpu.captureState();
	machine.gxGpu.reset();
	assert.equal(memory.readMappedU32LE(IO_SYS_FRAME_MS_Q16), 1_317_011);
	machine.gxGpu.restoreState(saved);
	assert.equal(timing.frameDurationMillisecondsQ16, 3_892_851_843);
	assert.equal(memory.readMappedU32LE(IO_SYS_FRAME_MS_Q16), 3_892_851_843);
	assert.equal(timing.frameDurationMs, 3_205_128.205128205);
});

test('system print registers latch writes and publish complete host lines', () => {
	const memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	const machine = new Machine(memory, new SystemResetInputSource(), PSX_MACHINE_SPEC);
	machine.resetDevices();
	const output = machine.systemDebugTransmit;

	memory.writeMappedU32LE(IO_SYS_PRINT_CHAR, 0x68);
	memory.writeMappedU32LE(IO_SYS_PRINT_CHAR, 0x69);
	memory.writeMappedU32LE(IO_SYS_PRINT_FLUSH, 1);
	assert.equal(output.availableByteCount(), 3);
	assert.deepEqual([
		output.readByte(),
		output.readByte(),
		output.readByte(),
	], [0x68, 0x69, 0x0a]);
	assert.equal(memory.readMappedU32LE(IO_SYS_PRINT_CHAR), 0x69);
	assert.equal(memory.readMappedU32LE(IO_SYS_PRINT_FLUSH), 1);

	const state = output.captureState();
	output.reset();
	output.restoreState(state);
	assert.equal(memory.readMappedU32LE(IO_SYS_PRINT_CHAR), 0x69);
	assert.equal(memory.readMappedU32LE(IO_SYS_PRINT_FLUSH), 1);
	assert.equal(output.availableByteCount(), 0);

	memory.writeMappedU32LE(IO_SYS_PRINT_CHAR, 0x20ac);
	memory.writeMappedU32LE(IO_SYS_PRINT_FLUSH, 1);
	assert.equal(output.availableByteCount(), 4);
	assert.deepEqual([
		output.readByte(),
		output.readByte(),
		output.readByte(),
		output.readByte(),
	], [0xe2, 0x82, 0xac, 0x0a]);
	assert.equal(memory.readMappedU32LE(IO_SYS_PRINT_CHAR), 0x20ac);
	assert.equal(memory.readMappedU32LE(IO_SYS_PRINT_FLUSH), 1);

	output.reset();
	memory.writeMappedU32LE(IO_SYS_PRINT_CHAR, 0x6f);
	memory.writeMappedU32LE(IO_SYS_PRINT_CHAR, 0x6b);
	memory.writeMappedU32LE(IO_SYS_PRINT_FLUSH, 1);
	for (let index = 0; index < SYS_PRINT_BUFFER_BYTES; index += 1) {
		memory.writeMappedU32LE(IO_SYS_PRINT_CHAR, 0x78);
	}
	memory.writeMappedU32LE(IO_SYS_PRINT_FLUSH, 1);
	assert.equal(output.availableByteCount(), 3);
	assert.deepEqual([
		output.readByte(),
		output.readByte(),
		output.readByte(),
	], [0x6f, 0x6b, 0x0a]);
	memory.writeMappedU32LE(IO_SYS_PRINT_CHAR, 0x79);
	memory.writeMappedU32LE(IO_SYS_PRINT_FLUSH, 1);
	assert.equal(output.availableByteCount(), 2);
	assert.equal(output.readByte(), 0x79);
	assert.equal(output.readByte(), 0x0a);
});
