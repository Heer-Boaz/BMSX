/// <reference types="@webgpu/types" />
import type { VideoMemoryImage } from 'bmsx-common/memory_image';
import { GX_GPU_VRAM_ADDRESS_ROW_BYTE_COUNT, GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import type { GxGpu } from '../../../machine/devices/gx/gpu';
import type { GxGpuDeviceOutput } from '../../../machine/devices/gx/device_output';
import type { HostOverlayFrame } from '../../host_overlay/overlay_queue';
import { WebGPUHostOverlay } from '../../host_overlay/webgpu/pipeline';
import { compileDisplayPrograms, type WebGPUDisplayPrograms, WebGPUDisplay } from '../../post/crt/webgpu/pipeline';
import { WebGPUDeviceQuantize } from '../../post/device_quantize/webgpu/pipeline';
import type { CRTPipelineState, DeviceQuantizePipelineState, GxGpuPipelineState, Host2DPipelineState } from '../../presentation_chain';
import type { GPUBackend } from '../backend';
import type { SampledTextureFormat } from '../texture_params';
import {
	captureGxGpuVramCheckpoint, captureRenderedVramSnapshot, compileGxGpuPrograms, type GxGpuPrograms,
	recordGxGpuVramCommands, WebGpuGxGpuState,
} from './gx_gpu';

export class WebGPUBackend implements GPUBackend {
	readonly type = 'webgpu';
	readonly gxGpuVramTextureRowMask: number;
	readonly gxGpuVramPhysicalWordMask: number;
	private readonly views = new WeakMap<GPUTexture, GPUTextureView>();
	private readonly attachment: GPURenderPassColorAttachment = {
		view: null, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store',
	};
	private readonly pass: GPURenderPassDescriptor = { colorAttachments: [this.attachment] };
	private gxGpuState: WebGpuGxGpuState;
	private display: WebGPUDisplay;
	private deviceQuantize: WebGPUDeviceQuantize;
	private overlay: WebGPUHostOverlay;
	private layers = 0;

	static async create(device: GPUDevice, context: GPUCanvasContext, format: GPUTextureFormat, gxGpuVramBytes: number): Promise<WebGPUBackend> {
		const rows = gxGpuVramBytes / GX_GPU_VRAM_ADDRESS_ROW_BYTE_COUNT;
		const [gx, display] = await Promise.all([
			compileGxGpuPrograms(device, rows - 1),
			compileDisplayPrograms(device, format),
		]);
		return new WebGPUBackend(device, context, format, rows, gx, display);
	}

	private constructor(readonly device: GPUDevice, readonly context: GPUCanvasContext, readonly canvasFormat: GPUTextureFormat,
		readonly gxGpuVramTextureRows: number, readonly gxPrograms: GxGpuPrograms, readonly displayPrograms: WebGPUDisplayPrograms) {
		this.gxGpuVramTextureRowMask = gxGpuVramTextureRows - 1;
		this.gxGpuVramPhysicalWordMask = gxGpuVramTextureRows * GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
	}

	initializePresentation(): void {
		this.gxGpuState = new WebGpuGxGpuState(this);
		this.display = new WebGPUDisplay(this, this.gxGpuState.display);
	}

	releasePresentation(): void {
		this.overlay?.dispose();
		this.overlay = null;
		this.deviceQuantize?.dispose();
		this.deviceQuantize = null;
		this.display.dispose();
		this.display = null;
		this.gxGpuState.dispose();
		this.gxGpuState = null;
	}

	resizePresentationTarget(width: number, height: number): void {
		this.context.canvas.width = width;
		this.context.canvas.height = height;
	}

	textureView(texture: GPUTexture): GPUTextureView {
		let view = this.views.get(texture);
		if (!view) {
			view = texture.createView();
			this.views.set(texture, view);
		}
		return view;
	}

	createSampledTexture(data: Uint8Array, width: number, height: number, format: SampledTextureFormat = 'rgba8unorm'): GPUTexture {
		const texture = this.device.createTexture({
			size: { width, height }, format,
			usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
		});
		const bytesPerRow = format === 'r8unorm' ? width : width * 4;
		this.device.queue.writeTexture({ texture }, data, { bytesPerRow }, { width, height });
		return texture;
	}

	createColorTexture(width: number, height: number, clear: boolean): GPUTexture {
		// Retain the game image in capture order, independent of the canvas format.
		const texture = this.device.createTexture({
			size: { width, height }, format: 'rgba8unorm',
			usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
		});
		if (clear) {
			this.attachment.view = this.textureView(texture);
			this.gxGpuState.targets.stream.outsidePass().beginRenderPass(this.pass).end();
		}
		return texture;
	}

	destroyTexture(texture: GPUTexture): void {
		this.views.delete(texture);
		texture.destroy();
	}

	async readColorTexture(texture: GPUTexture, state: GxGpuPipelineState): Promise<Uint8Array<ArrayBuffer>> {
		const { width, height } = state;
		const stride = width * 4, bytesPerRow = (stride + 255) & ~255;
		const buffer = this.device.createBuffer({ size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
		try {
			const encoder = this.device.createCommandEncoder();
			texture = this.gxGpuState.display.capture(encoder, texture, state);
			encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, { width, height });
			this.device.queue.submit([encoder.finish()]);
			await buffer.mapAsync(GPUMapMode.READ);
			const mapped = buffer.getMappedRange();
			if (bytesPerRow === stride) return new Uint8Array(mapped.slice(0));
			const src = new Uint32Array(mapped), dst = new Uint32Array(width * height);
			for (let y = 0; y < height; ++y) {
				const from = y * (bytesPerRow >>> 2), to = y * width;
				for (let x = 0; x < width; ++x) dst[to + x] = src[from + x];
			}
			return new Uint8Array(dst.buffer);
		} finally {
			buffer.destroy();
		}
	}

	beginFrame(): void {
		this.layers = 0;
	}

	executeGxGpuPresentation(output: GxGpuDeviceOutput, state: GxGpuPipelineState, commit: boolean, quantize: boolean): GPUTexture | null {
		const gx = this.gxGpuState;
		if (commit) gx.targets.regions.pinnedDisplay = -1;
		recordGxGpuVramCommands(gx, output, output.commandBuffer.presentCommandCount);
		if (!commit) return null;
		const scanout = output.pcrtcScanout;
		if (scanout.outputWidth === state.width && scanout.outputHeight === state.height) {
			const texture = gx.display.select(scanout, quantize);
			if (texture !== null) return texture;
		}
		gx.display.release();
		const target = (state.target ??= this.createColorTexture(state.width, state.height, false)) as GPUTexture;
		gx.scanout.draw(target, scanout);
		return target;
	}

	releaseGxGpuDisplay(): void {
		this.gxGpuState.display.release();
	}

	renderDeviceQuantize(state: DeviceQuantizePipelineState): void {
		const gx = this.gxGpuState;
		this.deviceQuantize ??= new WebGPUDeviceQuantize(this, gx.display);
		this.deviceQuantize.draw(gx.targets.stream.outsidePass(), state);
		gx.display.release();
	}

	presentTexture(texture: GPUTexture): void {
		this.display.prepare(texture);
	}

	renderCRT(state: CRTPipelineState): void {
		this.display.prepareCRT(this.gxGpuState.targets.stream.outsidePass(), state);
	}

	renderHost2D(state: Host2DPipelineState, frame: HostOverlayFrame): void {
		this.overlay ??= new WebGPUHostOverlay(this, this.gxGpuState.targets.stream, this.gxGpuState.display);
		this.overlay.prepare(this.layers++, state, frame);
	}

	endFrame(): void {
		// All offscreen work (including dirty host mesh targets) precedes
		// one canvas pass. Neither overlay needs to reload the canvas.
		const stream = this.gxGpuState.targets.stream;
		this.attachment.view = this.context.getCurrentTexture().createView();
		const pass = stream.outsidePass().beginRenderPass(this.pass);
		this.display.draw(pass);
		for (let i = 0; i < this.layers; ++i) this.overlay.draw(pass, i);
		pass.end();
		stream.submit();
	}

	executeGxGpuCommandDrain(gxGpu: GxGpu): void {
		const output = gxGpu.readDeviceOutput();
		// A sealed scanout can precede this drain in the same host frame.
		// Submit it before reusing the geometry and texture upload buffers.
		this.gxGpuState.targets.stream.submit();
		recordGxGpuVramCommands(this.gxGpuState, output, output.commandBuffer.commandCount);
		this.gxGpuState.targets.stream.submit();
		gxGpu.retireExecutedCommands();
	}

	executeGxGpuReadback(gxGpu: GxGpu): void {
		this.gxGpuState.targets.stream.submit();
		this.gxGpuState.serviceReadback(gxGpu);
	}

	async finishGxGpuReadbacks(): Promise<void> {
		// Completion can submit a deferred GPUREAD; drain the entire chain.
		while (this.gxGpuState.gpureadCompletion !== null) await this.gxGpuState.gpureadCompletion;
	}

	captureGxGpuVramSnapshot(gxGpu: GxGpu): Promise<void> {
		return captureRenderedVramSnapshot(this.gxGpuState, gxGpu, gxGpu.readVramCaptureOutput());
	}

	captureGxGpuVramCheckpoint(gxGpu: GxGpu, video: VideoMemoryImage): void {
		captureGxGpuVramCheckpoint(this.gxGpuState, gxGpu, gxGpu.readVramCaptureOutput(), video.slot);
	}

	restoreGxGpuVramCheckpoint(video: VideoMemoryImage): void {
		this.gxGpuState.readback.restoreCheckpoint(video.slot);
	}

	releaseGxGpuVramCheckpoints(): void {
		this.gxGpuState.readback.releaseCheckpoints();
	}
}
