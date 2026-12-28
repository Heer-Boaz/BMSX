import type { VideoMemoryImage } from 'bmsx-common/memory_image';
import type { GxGpu } from '../../machine/devices/gx/gpu';
import type { GxGpuDeviceOutput } from '../../machine/devices/gx/device_output';
import type { HostOverlayFrame } from '../host_overlay/overlay_queue';
import type { VideoPresenter } from '../video_presenter';
import type { CRTPipelineState, DeviceQuantizePipelineState, GxGpuPipelineState, Host2DPipelineState } from '../presentation_chain';

export type HeadlessTexture = { width: number; height: number; pixels: Uint8Array<ArrayBuffer>; words: Uint32Array<ArrayBuffer> };
export type TextureHandle = WebGLTexture | GPUTexture | HeadlessTexture;
export type BackendContext = WebGL2RenderingContext | GPUCanvasContext | null;

export interface GPUBackend {
	readonly type: 'webgpu' | 'webgl2' | 'headless';
	readonly context: BackendContext;

	createColorTexture(width: number, height: number, clear: boolean): TextureHandle;
	destroyTexture(handle: TextureHandle): void;
	/** An owned top-down, opaque RGBA8 copy of the game image, before host effects. */
	readColorTexture(handle: TextureHandle, state: GxGpuPipelineState): Promise<Uint8Array<ArrayBuffer>>;

	resizePresentationTarget(width: number, height: number): void;
	initializePresentation(presenter: VideoPresenter): void;
	releasePresentation(): void;
	/** Always submit GP0. A commit returns the displayed texture, borrowed until the next commit. */
	executeGxGpuPresentation(output: GxGpuDeviceOutput, state: GxGpuPipelineState, commit: boolean, quantize: boolean): TextureHandle | null;
	releaseGxGpuDisplay?(): void;
	renderDeviceQuantize(state: DeviceQuantizePipelineState): void;
	presentTexture(texture: TextureHandle): void;
	renderCRT?(state: CRTPipelineState): void;
	renderHost2D(state: Host2DPipelineState, frame: HostOverlayFrame): void;

	beginFrame(): void;
	endFrame(): void;
	executeGxGpuCommandDrain(gxGpu: GxGpu): void;
	executeGxGpuReadback(gxGpu: GxGpu): void;
	/** Complete callbacks writing machine-owned readback buffers before replacement. */
	finishGxGpuReadbacks(): void | Promise<void>;
	/** Download rendered VRAM into the machine's snapshot bytes, for a save state. */
	captureGxGpuVramSnapshot(gxGpu: GxGpu): void | Promise<void>;
	/** Keep rendered VRAM in a history slot, where the backend holds VRAM. Nothing is downloaded. */
	captureGxGpuVramCheckpoint(gxGpu: GxGpu, video: VideoMemoryImage): void;
	restoreGxGpuVramCheckpoint(video: VideoMemoryImage): void;
	releaseGxGpuVramCheckpoints(): void;
}
