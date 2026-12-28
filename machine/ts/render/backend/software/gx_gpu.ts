import type { GxGpu } from '../../../machine/devices/gx/gpu';
import type { GxGpuDeviceOutput } from '../../../machine/devices/gx/device_output';
import { executeGxGpuSoftwareCommands } from './gx_gpu_commands';
import type { GxGpuSoftwareState } from './gx_gpu_state';

export function executeGxGpuSoftwareVramCommands(software: GxGpuSoftwareState, source: GxGpuDeviceOutput, commandLimit: number): void {
	const commandBuffer = source.commandBuffer;
	const readback = source.readbackPort;
	const commandSerial = commandBuffer.serial;
	if (software.vramSerial !== source.vramSerial) {
		if (software.vram !== source.vram) {
			software.vram = source.vram;
			software.vramPairs = new Uint32Array(source.vram.buffer);
			software.vramBytes = new Uint8Array(source.vram.buffer);
		}
		software.vramSerial = source.vramSerial;
		software.textureCache.clear();
	}
	if (software.processedCommandSerial !== commandSerial) {
		software.processedCommandCount = commandBuffer.commandHead;
		software.processedCommandSerial = commandSerial;
	}
	software.processedCommandCount = executeGxGpuSoftwareCommands(software, commandBuffer, software.processedCommandCount, commandBuffer.commandHead + commandLimit);
	if (readback.claimReadback(commandLimit)) readback.completeReadback(readback.token);
}

export function captureGxGpuVramSnapshot(software: GxGpuSoftwareState, gxGpu: GxGpu): void {
	const output = gxGpu.readVramCaptureOutput();
	const commandCount = output.commandBuffer.commandCount;
	executeGxGpuSoftwareVramCommands(software, output, commandCount);
	if (commandCount !== 0) gxGpu.retireExecutedCommands();
}

export function captureGxGpuVramCheckpoint(software: GxGpuSoftwareState, gxGpu: GxGpu, slot: number): void {
	captureGxGpuVramSnapshot(software, gxGpu);
	(software.vramCheckpoints[slot] ??= new Uint16Array(software.vram.length)).set(software.vram);
}

export function restoreGxGpuVramCheckpoint(software: GxGpuSoftwareState, slot: number): void {
	software.vram.set(software.vramCheckpoints[slot]);
	software.textureCache.clear();
}
