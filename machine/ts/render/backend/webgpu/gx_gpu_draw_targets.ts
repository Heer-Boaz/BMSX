import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import { GX_GPU_DISPLAY_TARGET, GX_GPU_DRAW_TARGET_COUNT, GxGpuDrawTargets } from '../gx_gpu_draw_targets';
import type { WebGPUBackend } from './backend';
import { GxGpuDrawStream } from './gx_gpu_stream';

// Destination alpha contains the exact hardware mask bit. A protected word
// keeps its RGB and its own alpha instead of requiring a destination copy.
const MASK_TEST: GPUBlendComponent = { srcFactor: 'one-minus-dst-alpha', dstFactor: 'dst-alpha' };
export const GX_GPU_CHECK_MASK: GPUBlendState = { color: MASK_TEST, alpha: MASK_TEST };

export class WebGpuGxGpuDrawTargets {
	readonly stream: GxGpuDrawStream;
	readonly regions: GxGpuDrawTargets;
	readonly textures = new Array<GPUTexture>(GX_GPU_DISPLAY_TARGET + 1);
	readonly sourceLayout: GPUBindGroupLayout;
	readonly source: GPUBindGroup;
	readonly readLayout: GPUBindGroupLayout;
	private readonly rects = new Uint32Array(GX_GPU_DRAW_TARGET_COUNT * 4);
	private readonly readBuffer: GPUBuffer;
	private readRevision = 0;
	private readGroup: GPUBindGroup = null;
	private readonly from = { x: 0, y: 0 };
	private readonly to = { x: 0, y: 0 };
	private readonly copySource: GPUTexelCopyTextureInfo = { texture: null, origin: this.from };
	private readonly copyTarget: GPUTexelCopyTextureInfo = { texture: null, origin: this.to };
	private readonly extent = { width: 0, height: 0 };

	constructor(readonly backend: WebGPUBackend) {
		const device = backend.device, rows = backend.gxGpuVramTextureRows;
		this.stream = new GxGpuDrawStream(backend);
		this.regions = new GxGpuDrawTargets(rows, this.allocate, this.copy,
			(index, word) => this.stream.beginPass(this.textures[index], word), this.swapDisplay);
		this.allocate(GX_GPU_DRAW_TARGET_COUNT, GX_GPU_VRAM_X_ADDRESS_PERIOD, rows);
		const base = backend.textureView(this.textures[GX_GPU_DRAW_TARGET_COUNT]);
		this.sourceLayout = device.createBindGroupLayout({
			entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} }],
		});
		this.source = device.createBindGroup({ layout: this.sourceLayout, entries: [{ binding: 0, resource: base }] });
		const visibility = GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE;
		this.readLayout = device.createBindGroupLayout({ entries: [
			{ binding: 0, visibility, texture: {} },
			{ binding: 1, visibility, texture: {} },
			{ binding: 2, visibility, texture: {} },
			{ binding: 3, visibility, buffer: {} },
		] });
		this.readBuffer = device.createBuffer({ size: this.rects.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
	}

	private readonly allocate = (index: number, width: number, height: number): void => {
		const old = this.textures[index];
		if (old) this.stream.retire(old);
		this.textures[index] = this.backend.device.createTexture({
			size: { width, height }, format: 'rgba8unorm',
			usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
				| GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
		});
		if (index !== GX_GPU_DISPLAY_TARGET) this.readGroup = null;
	};

	private readonly swapDisplay = (index: number): void => {
		const held = this.textures[index];
		this.textures[index] = this.textures[GX_GPU_DISPLAY_TARGET];
		this.textures[GX_GPU_DISPLAY_TARGET] = held;
		this.readGroup = null;
	};

	private readonly copy = (source: number, target: number, sx: number, sy: number,
		x: number, y: number, width: number, height: number): void => {
		this.copySource.texture = this.textures[source];
		this.copyTarget.texture = this.textures[target];
		this.from.x = sx;
		this.from.y = sy;
		this.to.x = x;
		this.to.y = y;
		this.extent.width = width;
		this.extent.height = height;
		this.stream.outsidePass().copyTextureToTexture(this.copySource, this.copyTarget, this.extent);
	};

	// Scanout, GPUREAD and checkpoints all consume the resident image.
	// An unallocated slot has no bounds but still needs a bound texture.
	read(): GPUBindGroup {
		const regions = this.regions, backend = this.backend;
		if (this.readRevision !== regions.revision) {
			for (let i = 0; i < regions.entries.length; ++i) {
				const entry = regions.entries[i], bounds = entry.bounds;
				this.rects[i * 4] = bounds.left;
				this.rects[i * 4 + 1] = bounds.top;
				this.rects[i * 4 + 2] = entry.valid ? bounds.right : 0;
				this.rects[i * 4 + 3] = entry.valid ? bounds.bottom : 0;
			}
			backend.device.queue.writeBuffer(this.readBuffer, 0, this.rects);
			this.readRevision = regions.revision;
		}
		if (!this.readGroup) {
			const base = this.textures[GX_GPU_DRAW_TARGET_COUNT];
			this.readGroup = backend.device.createBindGroup({ layout: this.readLayout, entries: [
				{ binding: 0, resource: backend.textureView(base) },
				{ binding: 1, resource: backend.textureView(this.textures[0] ?? base) },
				{ binding: 2, resource: backend.textureView(this.textures[1] ?? base) },
				{ binding: 3, resource: { buffer: this.readBuffer } },
			] });
		}
		return this.readGroup;
	}

	dispose(): void {
		this.stream.dispose();
		this.readBuffer.destroy();
		for (const texture of this.textures) texture?.destroy();
	}
}
