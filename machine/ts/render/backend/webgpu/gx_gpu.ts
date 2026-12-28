import type { GxGpu } from '../../../machine/devices/gx/gpu';
import type { GxGpuDeviceOutput } from '../../../machine/devices/gx/device_output';
import type { GxGpuCommandBufferView } from '../../../machine/devices/gx/gpu_command_buffer';
import { GX_GPU_READBACK_SUBMITTED } from '../../../machine/devices/gx/gpu_readback';
import { GxGpuDirtyRegions } from '../gx_gpu_dirty_regions';
import { GxGpuMaterial } from '../gx_gpu_geometry';
import type { WebGPUBackend } from './backend';
import { WebGpuGxGpuDrawTargets } from './gx_gpu_draw_targets';
import { compileGxGpuRasterPipelines, GxGpuRasterPrograms } from './gx_gpu_raster_program';
import { compileGxGpuReadbackPipeline, GxGpuReadback } from './gx_gpu_readback';
import { GxGpuDisplay } from './gx_gpu_display';
import { GxGpuScanout } from './gx_gpu_scanout';
import { compileGxGpuTransferPipelines, type GxGpuTransferPipelines, WebGpuGxGpuTransfer } from './gx_gpu_transfer';

export type GxGpuPrograms = {
	sourceLayout: GPUBindGroupLayout;
	readLayout: GPUBindGroupLayout;
	raster: GPURenderPipeline[][];
	transfer: GxGpuTransferPipelines;
	readback: GPUComputePipeline;
};

// Pipelines and their shared layouts live with the device, not with a
// particular presentation's VRAM, stream buffers or rewind checkpoints.
export async function compileGxGpuPrograms(device: GPUDevice, yMask: number): Promise<GxGpuPrograms> {
	const sourceLayout = device.createBindGroupLayout({
		entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} }],
	});
	const visibility = GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE;
	const readLayout = device.createBindGroupLayout({ entries: [
		{ binding: 0, visibility, texture: {} },
		{ binding: 1, visibility, texture: {} },
		{ binding: 2, visibility, texture: {} },
		{ binding: 3, visibility, buffer: {} },
	] });
	const [raster, transfer, readback] = await Promise.all([
		compileGxGpuRasterPipelines(device, sourceLayout, yMask),
		compileGxGpuTransferPipelines(device, sourceLayout),
		compileGxGpuReadbackPipeline(device, readLayout),
	]);
	return { sourceLayout, readLayout, raster, transfer, readback };
}

export class WebGpuGxGpuState {
	readonly inputReads = new GxGpuDirtyRegions();
	readonly targets: WebGpuGxGpuDrawTargets;
	readonly raster: GxGpuRasterPrograms;
	readonly transfer: WebGpuGxGpuTransfer;
	readonly readback: GxGpuReadback;
	readonly display: GxGpuDisplay;
	readonly scanout: GxGpuScanout;
	vramSerial = 0n;
	processedCommandSerial = 0;
	processedCommandCount = 0;
	gpureadCompletion: Promise<void> = null;
	private gpureadDeferredGpu: GxGpu = null;
	private gpureadDeferredToken = 0;

	constructor(readonly backend: WebGPUBackend) {
		this.targets = new WebGpuGxGpuDrawTargets(backend);
		this.raster = new GxGpuRasterPrograms(this.targets);
		this.transfer = new WebGpuGxGpuTransfer(this.targets, this.inputReads);
		this.readback = new GxGpuReadback(this.targets, this.transfer);
		this.display = new GxGpuDisplay(this.targets);
		this.scanout = new GxGpuScanout(this.targets);
	}

	serviceReadback(gpu: GxGpu): void {
		const source = gpu.readDeviceOutput();
		const token = source.readbackPort.submitReadback();
		if (this.gpureadCompletion) {
			this.gpureadDeferredGpu = gpu;
			this.gpureadDeferredToken = token;
			return;
		}
		this.executeReadback(gpu, source);
	}

	private executeReadback(gpu: GxGpu, source: GxGpuDeviceOutput): void {
		recordGxGpuVramCommands(this, source, source.commandBuffer.commandCount);
		this.gpureadCompletion = this.readback.complete(gpu, source.readbackPort).then(this.finishReadback);
	}

	private readonly finishReadback = (): void => {
		this.gpureadCompletion = null;
		const gpu = this.gpureadDeferredGpu;
		if (!gpu) return;
		this.gpureadDeferredGpu = null;
		const source = gpu.readDeviceOutput(), port = source.readbackPort;
		if (port.state.phase === GX_GPU_READBACK_SUBMITTED && port.token === this.gpureadDeferredToken) {
			this.executeReadback(gpu, source);
		}
	};

	dispose(): void {
		this.readback.dispose();
		this.display.dispose();
		this.scanout.dispose();
		this.transfer.dispose();
		this.targets.dispose();
	}
}

function executeNewGxGpuCommands(gx: WebGpuGxGpuState, commands: GxGpuCommandBufferView, limit: number): void {
	const stream = gx.targets.stream, regions = gx.targets.regions, geometry = stream.geometry;
	gx.transfer.prepare(commands, gx.processedCommandCount, limit);
	geometry.commandIndex = gx.processedCommandCount;
	while (geometry.commandIndex < limit) {
		geometry.build(commands, limit, gx.backend.gxGpuVramTextureRowMask, false);
		if (geometry.vertexBytes) stream.uploadGeometry();
		for (let i = 0; i < geometry.batchCount;) {
			const batch = geometry.batches[i];
			if (batch.state.material === GxGpuMaterial.Transfer) {
				gx.transfer.execute(commands, batch.transferIndex);
				++i;
			} else {
				const demand = regions.hasDirtyTargets() ? gx.inputReads : null;
				const end = geometry.collectReads(demand, i);
				if (demand && !demand.empty()) regions.synchronizeSource(demand);
				while (i < end) regions.drawBatch(geometry, i++, gx.raster.draw);
			}
		}
		// Submit before reusing the packed vertex and index ranges.
		if (geometry.commandIndex < limit) stream.submit();
	}
	gx.processedCommandCount = limit;
}

export function recordGxGpuVramCommands(gx: WebGpuGxGpuState, source: GxGpuDeviceOutput,
	commandLimit: number): void {
	const commands = source.commandBuffer;
	const replace = gx.vramSerial !== source.vramSerial;
	if (replace || gx.processedCommandSerial !== commands.serial) {
		gx.processedCommandCount = commands.commandHead;
		gx.processedCommandSerial = commands.serial;
	}
	if (replace) {
		gx.readback.replace(source.vram);
		gx.vramSerial = source.vramSerial;
	}
	const limit = commands.commandHead + commandLimit;
	if (gx.processedCommandCount < limit) executeNewGxGpuCommands(gx, commands, limit);
}

export async function captureRenderedVramSnapshot(gx: WebGpuGxGpuState, gxGpu: GxGpu, output: GxGpuDeviceOutput): Promise<void> {
	const count = output.commandBuffer.commandCount;
	recordGxGpuVramCommands(gx, output, count);
	if (count) gxGpu.retireExecutedCommands();
	if (gx.gpureadCompletion) {
		gx.targets.stream.submit();
		await gx.backend.finishGxGpuReadbacks();
	}
	await gx.readback.captureSnapshot();
}

export function captureGxGpuVramCheckpoint(gx: WebGpuGxGpuState, gxGpu: GxGpu, output: GxGpuDeviceOutput, slot: number): void {
	const count = output.commandBuffer.commandCount;
	recordGxGpuVramCommands(gx, output, count);
	if (count) gxGpu.retireExecutedCommands();
	gx.readback.captureCheckpoint(slot);
}
