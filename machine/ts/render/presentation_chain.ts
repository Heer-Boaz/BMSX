import type { RgbaImage } from 'bmsx-common/rgba_image';
import type { GxGpuDeviceOutput } from '../machine/devices/gx/device_output';
import type { GPUBackend, TextureHandle } from './backend/backend';
import type { HostOverlayFrame } from './host_overlay/overlay_queue';
import type { VideoPresenter } from './video_presenter';
import { createCrtPassState, writeCrtPassState } from './post/crt/state';

// Only a composited display needs a full-size output texture. A direct
// display borrows its texture from the backend instead.
export type GxGpuPipelineState = { width: number; height: number; target: TextureHandle | null };

export interface CRTPipelineState {
	colorTex: TextureHandle;
	signalTex: TextureHandle | null;
	applyNoise: boolean;
	uniforms: Float32Array<ArrayBuffer>;
}

export type Host2DPipelineState = {
	width: number;
	height: number;
	overlayWidth: number;
	overlayHeight: number;
	frameTexture: TextureHandle;
	frameWidth: number;
	frameHeight: number;
};

export class PresentationChain {
	private readonly backend: GPUBackend;
	private retained: TextureHandle = null;
	private readonly gx: GxGpuPipelineState = { width: 0, height: 0, target: null };
	private readonly crt = createCrtPassState();
	private readonly host: Host2DPipelineState = {
		width: 0, height: 0, overlayWidth: 0, overlayHeight: 0, frameTexture: null, frameWidth: 0, frameHeight: 0,
	};

	constructor(private readonly presenter: VideoPresenter) {
		this.backend = presenter.backend;
		this.backend.initializePresentation(presenter);
	}

	public dispose(): void {
		this.releaseTargets();
		this.backend.releasePresentation();
	}

	public releaseTargets(): void {
		this.backend.releaseGxGpuDisplay?.();
		if (this.gx.target !== null) this.backend.destroyTexture(this.gx.target);
		if (this.crt.signalTex !== null) this.backend.destroyTexture(this.crt.signalTex);
		this.gx.target = null;
		this.retained = null;
		this.crt.colorTex = null;
		this.crt.signalTex = null;
		this.host.frameTexture = null;
	}

	public async capture(): Promise<RgbaImage> {
		const { width, height } = this.gx;
		return { width, height, pixels: await this.backend.readColorTexture(this.retained, this.gx) };
	}

	public submitScanout(output: GxGpuDeviceOutput, commit: boolean): void {
		const { presenter, backend, gx } = this;
		const width = gx.width = presenter.offscreenCanvasSize.x;
		const height = gx.height = presenter.offscreenCanvasSize.y;
		const display = backend.executeGxGpuPresentation(output, gx, commit);
		if (commit) {
			this.retained = display;
		} else if (this.retained === null) {
			// A hold before the first commit displays opaque black.
			this.retained = gx.target = backend.createColorTexture(width, height, true);
		}
	}

	public compose(frameIndex: number): void {
		const { presenter, backend } = this;
		if (presenter.crtActive && backend.renderCRT !== undefined) {
			writeCrtPassState(presenter, this.crt, frameIndex, this.retained);
			backend.renderCRT(this.crt);
		} else {
			backend.presentTexture(this.retained);
		}
		const queue = presenter.hostOverlayQueue;
		if (queue.hasPendingOverlayFrame()) this.drawOverlay(queue.consumeOverlayFrame());
		if (queue.hasPendingHostMenuFrame()) this.drawOverlay(queue.consumeHostMenuFrame());
	}

	private drawOverlay(frame: HostOverlayFrame): void {
		const { host, presenter } = this;
		host.width = presenter.canvasSize.x;
		host.height = presenter.canvasSize.y;
		host.overlayWidth = frame.logicalWidth;
		host.overlayHeight = frame.logicalHeight;
		host.frameTexture = this.retained;
		host.frameWidth = this.gx.width;
		host.frameHeight = this.gx.height;
		this.backend.renderHost2D(host, frame);
	}
}
