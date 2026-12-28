import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import type { GxGpu } from '../../../machine/devices/gx/gpu';
import type { GxGpuDeviceOutput } from '../../../machine/devices/gx/device_output';
import type { GxGpuCommandBufferView } from '../../../machine/devices/gx/gpu_command_buffer';
import type { RenderPassLibrary } from '../pass/library';
import type { RenderGraphPassContext, RenderPassStateRegistry } from '../backend';
import { GxGpuDirtyRegions } from '../gx_gpu_dirty_regions';
import { GxGpuGeometry, GxGpuMaterial } from '../gx_gpu_geometry';
import type { WebGLBackend } from './backend';
import { WebGLGxGpuDrawTargets } from './gx_gpu_draw_targets';
import { GxGpuRasterPrograms } from './gx_gpu_raster_program';
import { GxGpuReadback } from './gx_gpu_readback';
import { GxGpuScanout } from './gx_gpu_scanout';
import { WebGLGxGpuTransfer } from './gx_gpu_transfer';
import fullscreenVertex from './shaders/gx_gpu_scanout.vert.glsl';

type GxGpuVramSource = Pick<GxGpuDeviceOutput, 'commandBuffer' | 'readbackPort' | 'vramSnapshotBytes' | 'vramSnapshotSerial'>;

export class WebGLGxGpuState {
	readonly geometry = new GxGpuGeometry();
	readonly inputReads = new GxGpuDirtyRegions();
	readonly targets: WebGLGxGpuDrawTargets;
	readonly raster: GxGpuRasterPrograms;
	readonly transfer: WebGLGxGpuTransfer;
	readonly readback: GxGpuReadback;
	readonly scanout: GxGpuScanout;
	vramSnapshotSerial: bigint | null = null;
	processedCommandSerial = 0;
	processedCommandCount = 0;

	constructor(readonly backend: WebGLBackend) {
		const gl = backend.gl;
		const defines = `#define GX_GPU_VRAM_X_ADDRESS_PERIOD ${GX_GPU_VRAM_X_ADDRESS_PERIOD}
#define GX_GPU_VRAM_TEXTURE_ROWS ${backend.gxGpuVramTextureRows}
#define GX_GPU_VRAM_PHYSICAL_WORD_MASK ${backend.gxGpuVramPhysicalWordMask}u
`;
		this.targets = new WebGLGxGpuDrawTargets(backend);
		this.raster = new GxGpuRasterPrograms(this.targets, defines);
		this.transfer = new WebGLGxGpuTransfer(this.targets, this.inputReads, defines);
		const vertex = backend.compileShader(gl.VERTEX_SHADER, fullscreenVertex, 'gx_gpu_fullscreen', 'vs');
		this.readback = new GxGpuReadback(this.targets, vertex);
		this.scanout = new GxGpuScanout(this.targets, vertex, defines);
		gl.deleteShader(vertex);
	}
}

function executeNewGxGpuCommands(gx: WebGLGxGpuState, commands: GxGpuCommandBufferView, limit: number): void {
	const geometry = gx.geometry, regions = gx.targets.regions;
	gx.transfer.prepare(commands, gx.processedCommandCount, limit);
	geometry.commandIndex = gx.processedCommandCount;
	geometry.segment = 1;
	while (geometry.commandIndex < limit) {
		geometry.build(commands, limit, gx.backend.gxGpuVramTextureRowMask, false);
		if (geometry.indexCount) gx.raster.upload(geometry);
		for (let i = 0; i < geometry.batchCount;) {
			const batch = geometry.batches[i];
			if (batch.state.material === GxGpuMaterial.Transfer) {
				gx.transfer.execute(commands, batch.transferIndex);
				++i;
			} else {
				const demand = regions.hasDirtyTargets() ? gx.inputReads : null;
				const end = geometry.collectReads(demand, i);
				if (demand) regions.synchronizeSource(demand);
				while (i < end) regions.drawBatch(geometry, geometry.batches[i++], gx.raster.draw);
			}
		}
	}
	gx.processedCommandCount = limit;
}

export function executeGxGpuVramCommands(gx: WebGLGxGpuState, source: GxGpuVramSource, commandLimit: number): void {
	const commands = source.commandBuffer;
	const replace = gx.vramSnapshotSerial !== source.vramSnapshotSerial;
	if (replace || gx.processedCommandSerial !== commands.serial) {
		gx.processedCommandCount = commands.commandHead;
		gx.processedCommandSerial = commands.serial;
	}
	const limit = commands.commandHead + commandLimit;
	if (replace || gx.processedCommandCount < limit) {
		gx.targets.begin();
		if (replace) {
			gx.readback.snapshot.set(source.vramSnapshotBytes);
			gx.transfer.replace(gx.readback.snapshotWords);
			gx.vramSnapshotSerial = source.vramSnapshotSerial;
		}
		if (gx.processedCommandCount < limit) executeNewGxGpuCommands(gx, commands, limit);
		gx.targets.end();
	}
	gx.readback.complete(source.readbackPort, commandLimit);
}

export function captureRenderedVramSnapshot(gx: WebGLGxGpuState, gxGpu: GxGpu, output: GxGpuVramSource): void {
	const count = output.commandBuffer.commandCount;
	executeGxGpuVramCommands(gx, output, count);
	gx.readback.captureSnapshot();
	gx.vramSnapshotSerial = gxGpu.commitRenderedVramSnapshotBytes(gx.readback.snapshot, count);
}

export function captureGxGpuVramCheckpoint(gx: WebGLGxGpuState, gxGpu: GxGpu, output: GxGpuVramSource, slot: number): void {
	const count = output.commandBuffer.commandCount;
	executeGxGpuVramCommands(gx, output, count);
	if (count) gxGpu.retireExecutedCommands();
	gx.readback.captureCheckpoint(slot);
}

function renderGxGpuPass(
	gx: WebGLGxGpuState,
	fbo: WebGLFramebuffer,
	state: RenderPassStateRegistry['gx_gpu'],
	output: GxGpuDeviceOutput,
): void {
	executeGxGpuVramCommands(gx, output, output.commandBuffer.presentCommandCount);
	gx.scanout.draw(fbo, state.width, state.height, output.pcrtcScanout);
}

function writeGxGpuState(ctx: RenderGraphPassContext, state: RenderPassStateRegistry['gx_gpu']): void {
	state.width = ctx.presenter.offscreenCanvasSize.x;
	state.height = ctx.presenter.offscreenCanvasSize.y;
}

export function registerGxGpuPass(registry: RenderPassLibrary): void {
	const gx: RenderPassStateRegistry['gx_gpu'] = {
		width: 0,
		height: 0,
	};
	registry.register({
		id: 'gx_gpu',
		name: 'GXGPU',
		initialState: gx,
		graph: {
			writes: ['frame_color'],
			writeState: writeGxGpuState,
		},
		bootstrap: (backend) => {
			const webgl = backend as WebGLBackend;
			webgl.gxGpuState = new WebGLGxGpuState(webgl);
		},
		teardown: (backend) => {
			const webgl = backend as WebGLBackend, gx = webgl.gxGpuState;
			webgl.bindVertexArray(null);
			webgl.useProgram(null);
			gx.scanout.destroy();
			gx.readback.destroy();
			gx.transfer.destroy();
			gx.raster.destroy();
			gx.targets.destroy();
			webgl.gxGpuState = null;
		},
		exec: (backend: WebGLBackend, fbo, state: RenderPassStateRegistry['gx_gpu'], _pipelineHandle, output) => {
			renderGxGpuPass(backend.gxGpuState, fbo as WebGLFramebuffer, state, output);
		},
	});
}
