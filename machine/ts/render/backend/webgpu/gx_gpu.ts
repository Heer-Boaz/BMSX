import type { GxGpu } from '../../../machine/devices/gx/gpu';
import type { GxGpuDeviceOutput } from '../../../machine/devices/gx/device_output';
import { GX_GPU_READBACK_SUBMITTED, type GxGpuCommandBufferView } from '../../../machine/devices/gx/gpu_command_buffer';
import { GxGpuDirtyRegions } from '../gx_gpu_dirty_regions';
import { GxGpuMaterial } from '../gx_gpu_geometry';
import type { WebGPUBackend } from './backend';
import { WebGpuGxGpuDrawTargets } from './gx_gpu_draw_targets';
import { GxGpuRasterPrograms } from './gx_gpu_raster_program';
import { GxGpuReadback } from './gx_gpu_readback';
import { GxGpuScanout } from './gx_gpu_scanout';
import { WebGpuGxGpuTransfer } from './gx_gpu_transfer';

type GxGpuVramSource = Pick<GxGpuDeviceOutput, 'commandBuffer' | 'readbackPort' | 'vramSnapshotBytes' | 'vramSnapshotSerial'>;

export class WebGpuGxGpuState {
	readonly inputReads = new GxGpuDirtyRegions();
	readonly targets: WebGpuGxGpuDrawTargets;
	readonly raster: GxGpuRasterPrograms;
	readonly transfer: WebGpuGxGpuTransfer;
	readonly readback: GxGpuReadback;
	readonly scanout: GxGpuScanout;
	vramSnapshotSerial: bigint | null = null;
	processedCommandSerial = 0;
	processedCommandCount = 0;
	gpureadCompletion: Promise<void> = null;
	gpureadDeferredGpu: GxGpu = null;
	gpureadDeferredToken = 0;

	constructor(readonly backend: WebGPUBackend) {
		this.targets = new WebGpuGxGpuDrawTargets(backend);
		this.raster = new GxGpuRasterPrograms(this.targets);
		this.transfer = new WebGpuGxGpuTransfer(this.targets, this.inputReads);
		this.readback = new GxGpuReadback(this.targets, this.transfer);
		this.scanout = new GxGpuScanout(this.targets);
	}

	readonly finishReadback = (): void => {
		this.gpureadCompletion = null;
		const gpu = this.gpureadDeferredGpu;
		if (!gpu) return;
		this.gpureadDeferredGpu = null;
		const source = gpu.readDeviceOutput(), port = source.readbackPort;
		if (port.phase === GX_GPU_READBACK_SUBMITTED && port.token === this.gpureadDeferredToken) {
			recordGxGpuVramCommands(this, source, port.fenceCommandCount, true);
		}
	};

	dispose(): void {
		this.readback.dispose();
		this.scanout.dispose();
		this.transfer.dispose();
		this.targets.dispose();
	}
}

function executeNewGxGpuCommands(gx: WebGpuGxGpuState, commands: GxGpuCommandBufferView, limit: number): void {
	const stream = gx.targets.stream, regions = gx.targets.regions, geometry = stream.geometry;
	gx.transfer.prepare(commands, gx.processedCommandCount, limit);
	geometry.commandIndex = gx.processedCommandCount;
	geometry.segment = 1;
	while (geometry.commandIndex < limit) {
		geometry.build(commands, limit, gx.backend.gxGpuVramTextureRowMask, false);
		if (geometry.indexCount) stream.uploadGeometry();
		for (let i = 0; i < geometry.batchCount;) {
			const batch = geometry.batches[i];
			if (batch.state.material === GxGpuMaterial.Transfer) {
				gx.transfer.execute(commands, batch.transferIndex);
				++i;
			} else {
				const demand = regions.hasDirtyTargets() ? gx.inputReads : null;
				const end = geometry.collectReads(demand, i);
				if (demand && !demand.empty()) regions.synchronizeSource(demand);
				while (i < end) regions.drawBatch(geometry, geometry.batches[i++], gx.raster.draw);
			}
		}
		// Submit before reusing the packed vertex and index ranges.
		if (geometry.commandIndex < limit) stream.submit();
	}
	gx.processedCommandCount = limit;
}

export function recordGxGpuVramCommands(gx: WebGpuGxGpuState, source: GxGpuVramSource,
	commandLimit: number, readbackClaimed: boolean): void {
	const commands = source.commandBuffer;
	const replace = gx.vramSnapshotSerial !== source.vramSnapshotSerial;
	if (replace || gx.processedCommandSerial !== commands.serial) {
		gx.processedCommandCount = commands.commandHead;
		gx.processedCommandSerial = commands.serial;
	}
	if (replace) {
		gx.readback.replace(source.vramSnapshotBytes);
		gx.vramSnapshotSerial = source.vramSnapshotSerial;
	}
	const limit = commands.commandHead + commandLimit;
	if (gx.processedCommandCount < limit) executeNewGxGpuCommands(gx, commands, limit);
	const port = source.readbackPort;
	if (!gx.gpureadCompletion && (readbackClaimed || port.claimReadback(commandLimit))) {
		gx.gpureadCompletion = gx.readback.complete(port).then(gx.finishReadback);
	}
}

export function executeGxGpuVramCommands(gx: WebGpuGxGpuState, source: GxGpuVramSource, commandLimit: number): void {
	recordGxGpuVramCommands(gx, source, commandLimit, false);
	gx.targets.stream.submit();
}

export function serviceGxGpuReadback(gx: WebGpuGxGpuState, gxGpu: GxGpu, source: GxGpuVramSource): void {
	const port = source.readbackPort;
	if (gx.gpureadCompletion) {
		port.claimReadback(port.fenceCommandCount);
		gx.gpureadDeferredGpu = gxGpu;
		gx.gpureadDeferredToken = port.token;
		return;
	}
	executeGxGpuVramCommands(gx, source, port.fenceCommandCount);
}

export async function captureRenderedVramSnapshot(gx: WebGpuGxGpuState, gxGpu: GxGpu, output: GxGpuVramSource): Promise<void> {
	const count = output.commandBuffer.commandCount;
	recordGxGpuVramCommands(gx, output, count, false);
	if (gx.gpureadCompletion) {
		gx.targets.stream.submit();
		await gx.backend.finishGxGpuReadbacks();
	}
	await gx.readback.captureSnapshot();
	gx.vramSnapshotSerial = gxGpu.commitRenderedVramSnapshotBytes(gx.readback.snapshot, count);
}

export function captureGxGpuVramCheckpoint(gx: WebGpuGxGpuState, gxGpu: GxGpu, output: GxGpuVramSource, slot: number): void {
	const count = output.commandBuffer.commandCount;
	recordGxGpuVramCommands(gx, output, count, false);
	if (count) gxGpu.retireExecutedCommands();
	gx.readback.captureCheckpoint(slot);
}
