import { PresentationChain } from './presentation_chain';
import { BFont } from './shared/bitmap_font';
import type { vec2 } from 'bmsx-common/vector';
import type { BackendContext, GPUBackend } from './backend/backend';
import { DeviceQuantizeMode } from './post/device_quantize/mode';
import {
	DisplayPointMappingResult,
	mapDisplayPointToViewport,
	type VideoOutput,
} from './video_output';
import type { GxGpuDeviceOutput } from '../machine/devices/gx/device_output';
import { HostOverlayQueue } from './host_overlay/overlay_queue';
import type { RgbaImage } from 'bmsx-common/rgba_image';
import type { RectBounds } from 'bmsx-common/rect';

/** Published completed image only; held/partial repaints do not notify. */
export type GameFrameObserver = { committed(sequence: number): void };

const enum FrameSubmission { None, Held, Commit }

export class VideoPresenter {
	private gameFrameObserver: GameFrameObserver | null = null;
	public accessor default_font: BFont;
	/** Selected logical size for the next composition. */
	public readonly viewportSize: vec2;
	/** Logical coordinates of the last published presentation and its visible bounds. */
	public readonly displayedViewportSize: vec2;
	public readonly visibleViewportBounds: Readonly<RectBounds>;
	/** Allocated backing-buffer size; changes only when presenting. */
	public readonly canvasSize: vec2;
	public readonly nativeCtx: BackendContext;
	public readonly backend: GPUBackend;
	/** Native PCRTC source size, independent of the host presentation surface. */
	public offscreenCanvasSize: vec2;
	public readonly hostOverlayQueue = new HostOverlayQueue();

	public enable_noise = true;
	public enable_colorbleed = true;
	public enable_scanlines = true;
	public enable_blur = true;
	public enable_glow = true;
	public enable_fringing = true;
	public enable_aperture = false;
	public show_resource_usage_gizmo = false;
	public noiseIntensity = 0.3;
	public colorBleed: [number, number, number] = [0.02, 0.0, 0.0];
	public blurIntensity = 0.6;
	public glowColor: [number, number, number] = [0.12, 0.10, 0.09];
	public crt_postprocessing_enabled = true;

	private chain: PresentationChain;
	private submission = FrameSubmission.None;
	private frameIndex = 0;
	private _deviceQuantizeMode = DeviceQuantizeMode.None;
	private _deviceQuantizeConfigurationRevision = 0;
	private fixedRenderTargetSize = false;
	private readonly fixedTargetSize: vec2 = { x: 0, y: 0 };
	private committedSequence: number | undefined;

	constructor(private readonly output: VideoOutput, backend: GPUBackend, viewportWidth: number, viewportHeight: number) {
		this.backend = backend;
		this.nativeCtx = backend.context;
		this.viewportSize = { x: viewportWidth, y: viewportHeight };
		this.displayedViewportSize = { x: viewportWidth, y: viewportHeight };
		this.visibleViewportBounds = output.visibleViewportBounds;
		this.canvasSize = { x: viewportWidth, y: viewportHeight };
		this.offscreenCanvasSize = { x: viewportWidth, y: viewportHeight };
	}

	public get deviceQuantizeMode(): DeviceQuantizeMode {
		return this._deviceQuantizeMode;
	}

	public set deviceQuantizeMode(mode: DeviceQuantizeMode) {
		if (this._deviceQuantizeMode === mode) return;
		this._deviceQuantizeMode = mode;
		this._deviceQuantizeConfigurationRevision += 1;
	}

	public get deviceQuantizeConfigurationRevision(): number {
		return this._deviceQuantizeConfigurationRevision;
	}

	public get presentationSequence(): number {
		return this.frameIndex;
	}

	public setGameFrameObserver(observer: GameFrameObserver | null): void { this.gameFrameObserver = observer; }

	public get gameFrameSequence(): number | undefined { return this.committedSequence; }

	public captureGameFrame(): Promise<RgbaImage> {
		if (this.committedSequence === undefined) throw new Error('No completed game frame is available.');
		return this.chain.capture();
	}

	public initialize(): void {
		this.chain = new PresentationChain(this);
	}

	public dispose(): void {
		this.chain.dispose();
	}

	/** Machine output can change while a host surface owns the presentation size. */
	public setScanoutSize(width: number, height: number): void {
		if (!this.fixedRenderTargetSize) {
			this.viewportSize.x = width;
			this.viewportSize.y = height;
		}
		if (this.offscreenCanvasSize.x === width && this.offscreenCanvasSize.y === height) return;
		this.offscreenCanvasSize.x = width;
		this.offscreenCanvasSize.y = height;
		this.chain.releaseTargets();
		this.committedSequence = undefined;
		this._deviceQuantizeConfigurationRevision += 1;
	}

	/** Select raster allocation independently of the logical host composition. */
	public setFixedRenderTargetSize(width: number, height: number, viewportWidth: number, viewportHeight: number): void {
		this.fixedRenderTargetSize = true;
		this.fixedTargetSize.x = width;
		this.fixedTargetSize.y = height;
		this.viewportSize.x = viewportWidth;
		this.viewportSize.y = viewportHeight;
	}

	public useScanoutRenderTargetSize(): void {
		this.fixedRenderTargetSize = false;
		this.viewportSize.x = this.offscreenCanvasSize.x;
		this.viewportSize.y = this.offscreenCanvasSize.y;
	}

	/** Whether the options ask for the CRT; a plain copy presents the picture otherwise. */
	public get crtActive(): boolean {
		return this.crt_postprocessing_enabled
			&& (this.enable_noise
				|| this.enable_colorbleed
				|| this.enable_scanlines
				|| this.enable_blur
				|| this.enable_glow
				|| this.enable_fringing
				|| this.enable_aperture);
	}

	/** Target pixels per scanout pixel: only the CRT draws inside a source pixel, and the
	 * software backend has none. */
	public get presentationScale(): number {
		return this.crtActive && this.backend.renderCRT !== undefined ? this.output.presentationScale : 1;
	}

	public mapDisplayPointToViewport(screenX: number, screenY: number, target: vec2): boolean {
		return mapDisplayPointToViewport(
			this.output.measureDisplay(),
			this.displayedViewportSize.x,
			this.displayedViewportSize.y,
			screenX,
			screenY,
			target,
		) === DisplayPointMappingResult.Inside;
	}

	/** Read the completed field while it still owns VRAM. Composition can follow later. */
	public submitScanout(output: GxGpuDeviceOutput, commit: boolean): void {
		if (this.submission === FrameSubmission.None) this.backend.beginFrame();
		this.submission = commit ? FrameSubmission.Commit : FrameSubmission.Held;
		const { outputActive, outputWidth, outputHeight } = output.pcrtcScanout;
		if (outputActive && (this.offscreenCanvasSize.x !== outputWidth || this.offscreenCanvasSize.y !== outputHeight)) {
			this.setScanoutSize(outputWidth, outputHeight);
		}
		this.chain.submitScanout(output, commit);
	}

	public present(): void {
		// Size requests may arrive between frames. Allocate only when the new
		// target will actually be drawn, retaining the old image in the meantime.
		const scale = this.presentationScale;
		const width = this.fixedRenderTargetSize ? this.fixedTargetSize.x : this.offscreenCanvasSize.x * scale;
		const height = this.fixedRenderTargetSize ? this.fixedTargetSize.y : this.offscreenCanvasSize.y * scale;
		const resized = this.canvasSize.x !== width || this.canvasSize.y !== height;
		if (resized) {
			this.backend.resizePresentationTarget(width, height);
			this.canvasSize.x = width;
			this.canvasSize.y = height;
		}
		if (resized || this.displayedViewportSize.x !== this.viewportSize.x || this.displayedViewportSize.y !== this.viewportSize.y) {
			this.displayedViewportSize.x = this.viewportSize.x;
			this.displayedViewportSize.y = this.viewportSize.y;
			this.output.setDisplaySize(width, height, this.displayedViewportSize.x, this.displayedViewportSize.y);
		}
		const commit = this.submission === FrameSubmission.Commit;
		this.chain.compose(this.frameIndex);
		this.frameIndex = (this.frameIndex + 1) >>> 0;
		if (commit) this.committedSequence = this.frameIndex;
		this.backend.endFrame();
		this.submission = FrameSubmission.None;
		if (commit) this.gameFrameObserver?.committed(this.frameIndex);
	}
}
