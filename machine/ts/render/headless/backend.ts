import type { VideoMemoryImage } from 'bmsx-common/memory_image';
import type { GPUBackend, HeadlessTexture } from '../backend/backend';
import type { HostOverlayFrame } from '../host_overlay/overlay_queue';
import type { DeviceQuantizePipelineState, GxGpuPipelineState, Host2DPipelineState } from '../presentation_chain';
import type { GxGpuDeviceOutput } from '../../machine/devices/gx/device_output';
import { scanoutGxGpuSoftwareVram } from '../backend/software/gx_gpu_scanout';
import { applyHeadlessDeviceQuantize } from '../post/device_quantize/headless/pipeline';
import { captureGxGpuVramSnapshot, executeGxGpuSoftwareVramCommands } from '../backend/software/gx_gpu';
import { GxGpuSoftwareState } from '../backend/software/gx_gpu_state';
import type { GxGpu } from '../../machine/devices/gx/gpu';
import { renderHeadlessHost2DEntry, type HeadlessHost2DContext } from './host_2d';
import { HostAffineQuadCoverage } from './host_affine_quad';
import { HOST_SYSTEM_ATLAS } from '../host_overlay/atlas';
import { blitOpaquePixels } from '../shared/software_pixels';
import { HostOverlayRasterTransform } from '../host_overlay/transform';
import { HostOverlayClipState } from '../host_overlay/clip';
import { HostMeshSceneTargets } from '../host_overlay/mesh';
import { createHeadlessHostMeshTarget, disposeHeadlessHostMeshTarget, renderHeadlessHostMeshScene } from '../host_overlay/headless/mesh';

export interface HeadlessPresentedFrame {
	frameIndex: number;
	width: number;
	height: number;
}

export type HeadlessPresentedFrameListener = (frame: HeadlessPresentedFrame) => void;

export class HeadlessGPUBackend implements GPUBackend {
	public readonly context = null;
	public readonly type = 'headless';
	private readonly gxGpuSoftware: GxGpuSoftwareState;
	private framebufferPixels = new Uint8Array(0);
	private framebufferWords = new Uint32Array(0);
	public framebufferWidth = 0;
	public framebufferHeight = 0;
	private readonly presentedFrameListeners: HeadlessPresentedFrameListener[] = [];
	private readonly presentedFrame: HeadlessPresentedFrame = {
		frameIndex: 0,
		width: 0,
		height: 0,
	};
	private presentedFrameCount = 0;
	private readonly hostOverlayContext: HeadlessHost2DContext = {
		affineQuad: new HostAffineQuadCoverage(),
		framePixels: null,
		frameWidth: 0,
		frameHeight: 0,
		transform: new HostOverlayRasterTransform(),
		target: this.framebufferPixels,
		targetWords: this.framebufferWords,
		width: 0,
		colorValue: 0,
		backgroundColor: 0,
		lineHeight: 0,
		glyphRaster: 'bitmap',
		glyphAtlas: HOST_SYSTEM_ATLAS,
		glyphScreenRange: 1,
		clip: new HostOverlayClipState(),
		meshScenes: new HostMeshSceneTargets(createHeadlessHostMeshTarget, renderHeadlessHostMeshScene, disposeHeadlessHostMeshTarget),
	};

	constructor(gxGpuVramBytes: number) {
		this.gxGpuSoftware = new GxGpuSoftwareState(gxGpuVramBytes);
	}

	resizePresentationTarget(width: number, height: number): void {
		const byteLength = width * height * 4;
		if (this.framebufferPixels.byteLength !== byteLength) {
			const buffer = new ArrayBuffer(byteLength);
			this.framebufferPixels = new Uint8Array(buffer);
			this.framebufferWords = new Uint32Array(buffer);
			this.hostOverlayContext.target = this.framebufferPixels;
			this.hostOverlayContext.targetWords = this.framebufferWords;
		}
		this.framebufferWidth = width;
		this.framebufferHeight = height;
	}

	initializePresentation(): void {}

	releasePresentation(): void {
		this.hostOverlayContext.meshScenes.dispose();
	}

	public publishPresentation(): void {
		const frame = this.presentedFrame;
		frame.frameIndex = this.presentedFrameCount;
		frame.width = this.framebufferWidth;
		frame.height = this.framebufferHeight;
		this.presentedFrameCount += 1;
		for (let index = this.presentedFrameListeners.length - 1; index >= 0; index -= 1) {
			this.presentedFrameListeners[index](frame);
		}
	}

	public borrowPresentedPixels(): Uint8Array<ArrayBuffer> {
		return this.framebufferPixels;
	}

	public addPresentedFrameListener(listener: HeadlessPresentedFrameListener): void {
		this.presentedFrameListeners.push(listener);
	}

	public removePresentedFrameListener(listener: HeadlessPresentedFrameListener): void {
		const index = this.presentedFrameListeners.indexOf(listener);
		this.presentedFrameListeners.splice(index, 1);
	}

	public get latestPresentedFrame(): HeadlessPresentedFrame | null {
		return this.presentedFrameCount === 0 ? null : this.presentedFrame;
	}

	createColorTexture(width: number, height: number, clear: boolean): HeadlessTexture {
		const words = new Uint32Array(width * height);
		if (clear) words.fill(0xff000000);
		return { width, height, words, pixels: new Uint8Array(words.buffer) };
	}

	destroyTexture(texture: HeadlessTexture): void {
		if (this.hostOverlayContext.framePixels === texture.pixels) this.hostOverlayContext.framePixels = null;
	}

	async readColorTexture(texture: HeadlessTexture): Promise<Uint8Array<ArrayBuffer>> {
		const { words } = texture;
		const target = new Uint32Array(words.length);
		for (let i = 0; i < words.length; ++i) target[i] = words[i] | 0xff000000;
		return new Uint8Array(target.buffer);
	}

	executeGxGpuPresentation(output: GxGpuDeviceOutput, state: GxGpuPipelineState, commit: boolean): HeadlessTexture | null {
		const software = this.gxGpuSoftware;
		executeGxGpuSoftwareVramCommands(software, output, output.commandBuffer.presentCommandCount);
		if (!commit) return null;
		const target = (state.target ??= this.createColorTexture(state.width, state.height, false)) as HeadlessTexture;
		scanoutGxGpuSoftwareVram(software, state, output.pcrtcScanout, target.words);
		return target;
	}

	renderDeviceQuantize(state: DeviceQuantizePipelineState): void {
		const input = state.colorTex as HeadlessTexture;
		const target = state.targetColorTex as HeadlessTexture;
		applyHeadlessDeviceQuantize(input.pixels, target.pixels, state.width, state.height, state.luts);
	}

	presentTexture(source: HeadlessTexture): void {
		const width = this.framebufferWidth;
		const height = this.framebufferHeight;
		if (source.width === width && source.height === height) {
			const target = this.framebufferWords;
			const words = source.words;
			for (let i = 0; i < target.length; ++i) target[i] = words[i] | 0xff000000;
			return;
		}
		blitOpaquePixels(source.pixels, source.width, source.height, this.framebufferPixels, width,
			0, 0, width, height, 0, 0, width, height);
	}

	renderHost2D(state: Host2DPipelineState, frame: HostOverlayFrame): void {
		const ctx = this.hostOverlayContext;
		ctx.width = state.width;
		ctx.transform.reset(state.overlayWidth, state.overlayHeight, state.width, state.height);
		ctx.clip.reset(state.overlayWidth, state.overlayHeight, state.width, state.height);
		ctx.framePixels = (state.frameTexture as HeadlessTexture).pixels;
		ctx.frameWidth = state.frameWidth;
		ctx.frameHeight = state.frameHeight;
		for (let i = 0; i < frame.commandCount; ++i) {
			renderHeadlessHost2DEntry(ctx, frame.commandKinds[i], frame.commandRefs[i]);
		}
	}

	beginFrame(): void {}

	endFrame(): void {
		this.publishPresentation();
	}

	executeGxGpuCommandDrain(gxGpu: GxGpu): void {
		const output = gxGpu.readDeviceOutput();
		executeGxGpuSoftwareVramCommands(this.gxGpuSoftware, output, output.commandBuffer.commandCount);
		gxGpu.retireExecutedCommands();
	}

	executeGxGpuReadback(gxGpu: GxGpu): void {
		const output = gxGpu.readDeviceOutput();
		const count = output.commandBuffer.commandCount;
		if (count) executeGxGpuSoftwareVramCommands(this.gxGpuSoftware, output, count);
		output.readbackPort.completeReadback();
		gxGpu.retireExecutedCommands();
	}

	finishGxGpuReadbacks(): void { /* GPUREAD completes synchronously on this backend. */ }
	captureGxGpuVramSnapshot(gxGpu: GxGpu): void {
		captureGxGpuVramSnapshot(this.gxGpuSoftware, gxGpu);
	}
	captureGxGpuVramCheckpoint(gxGpu: GxGpu, video: VideoMemoryImage): void {
		captureGxGpuVramSnapshot(this.gxGpuSoftware, gxGpu);
		video.bytes.set(this.gxGpuSoftware.vramBytes);
	}
	restoreGxGpuVramCheckpoint(video: VideoMemoryImage): void {
		this.gxGpuSoftware.vramBytes.set(video.bytes);
		this.gxGpuSoftware.textureCache.clear();
	}
	releaseGxGpuVramCheckpoints(): void { /* CPU banks belong to history. */ }
}
