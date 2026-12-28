import { GX_GPU_BLEND_MODE_BACKGROUND_PLUS_QUARTER_FOREGROUND, gxGpuPair16 } from 'bmsx-spec/gx/gp0';
import { GxGpuGeometry, GxGpuMaterial, GxGpuRenderMode, gxGpuWriteQuadIndices, type GxGpuPrimitiveBatch } from '../gx_gpu_geometry';
import {
	gxGpuMaskBitSetWhileDrawing,
	gxGpuTextureWindowAndX, gxGpuTextureWindowAndY, gxGpuTextureWindowOrX, gxGpuTextureWindowOrY,
} from '../gx_gpu_render_rules';
import { GxGpuTransfer } from '../gx_gpu_transfer';
import type { GxGpuVramCopyRect } from '../gx_gpu_vram_rect';
import type { WebGPUBackend } from './backend';

// One record per draw. Indexed primitives select it with firstInstance;
// triangle instances use the same record as a constant vertex attribute.
export const GX_GPU_DRAW_LAYOUT: GPUVertexBufferLayout = {
	arrayStride: 16, stepMode: 'instance',
	attributes: [
		{ shaderLocation: 4, offset: 0, format: 'uint16x4' },
		{ shaderLocation: 5, offset: 8, format: 'uint8x4' },
		{ shaderLocation: 6, offset: 12, format: 'uint8x4' },
	],
};

// The fourth control byte is flat across the primitive (gx_gpu_raster.wgsl).
const enum DrawFlags { Raw = 1, Dither = 2, Split = 4, Average = 8, Quarter = 16 }

export class GxGpuDrawStream {
	readonly geometry = new GxGpuGeometry(true);
	readonly transfer = new GxGpuTransfer(2 * GxGpuTransfer.quadCapacity);
	private readonly drawCapacity = this.geometry.batches.length * 2;
	private readonly instances = new Uint8Array(this.drawCapacity * GX_GPU_DRAW_LAYOUT.arrayStride);
	private readonly placements = new Uint32Array(this.instances.buffer);
	private readonly instanceBuffer: GPUBuffer;
	private readonly vertexBuffer: GPUBuffer;
	private readonly indexBuffer: GPUBuffer;
	private readonly transferBuffer: GPUBuffer;
	private readonly quadIndexBuffer: GPUBuffer;
	private readonly buffers: GPUCommandBuffer[] = [];
	private readonly clearColor = { r: 0, g: 0, b: 0, a: 0 };
	private readonly attachment: GPURenderPassColorAttachment = {
		view: null, loadOp: 'load', storeOp: 'store', clearValue: this.clearColor,
	};
	private readonly passDescriptor: GPURenderPassDescriptor = { colorAttachments: [this.attachment] };
	private readonly retired: (GPUTexture | GPUBuffer)[] = [];
	private encoder: GPUCommandEncoder = null;
	private pass: GPURenderPassEncoder = null;
	private target: GPUTexture = null;
	private targetSize = 0;
	private drawOffset = 0;
	private boundPipeline: GPURenderPipeline;
	private boundSource: GPUBindGroup;
	private boundVertices: GPUBuffer;
	private vertexOffset = 0;
	private scissored = false;
	private drawCount = 0;

	constructor(private readonly backend: WebGPUBackend) {
		const device = backend.device, geometry = this.geometry;
		const vertices = GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST;
		this.vertexBuffer = device.createBuffer({ size: geometry.vertices.byteLength, usage: vertices });
		this.indexBuffer = device.createBuffer({ size: geometry.indices.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
		this.instanceBuffer = device.createBuffer({ size: this.instances.byteLength, usage: vertices });
		this.transferBuffer = device.createBuffer({ size: this.transfer.vertices.byteLength, usage: vertices });
		this.quadIndexBuffer = device.createBuffer({
			size: GxGpuTransfer.quadCapacity * 6 * 2, usage: GPUBufferUsage.INDEX, mappedAtCreation: true,
		});
		const indices = new Uint16Array(this.quadIndexBuffer.getMappedRange());
		for (let i = 0; i < GxGpuTransfer.quadCapacity; ++i) gxGpuWriteQuadIndices(indices, i * 6, i * 4);
		this.quadIndexBuffer.unmap();
	}

	uploadGeometry(): void {
		const geometry = this.geometry, queue = this.backend.device.queue;
		const indexBytes = (geometry.indexCount * 2 + 3) & ~3;
		queue.writeBuffer(this.vertexBuffer, 0, geometry.vertices.buffer, 0, geometry.vertexBytes);
		if (indexBytes) queue.writeBuffer(this.indexBuffer, 0, geometry.indices.buffer, 0, indexBytes);
	}

	// Texture copies, compute and scanout must be outside any VRAM render pass.
	outsidePass(): GPUCommandEncoder {
		if (this.pass) {
			this.pass.end();
			this.pass = null;
			this.target = null;
		}
		return this.encoder ??= this.backend.device.createCommandEncoder();
	}

	// Resources referenced by encoded commands must stay alive until submit.
	retire(resource: GPUTexture | GPUBuffer): void {
		if (this.encoder) this.retired.push(resource);
		else resource.destroy();
	}

	beginPass(texture: GPUTexture, clearWord: number): void {
		const encoder = this.outsidePass();
		this.attachment.view = this.backend.textureView(texture);
		this.attachment.loadOp = clearWord ? 'clear' : 'load';
		if (clearWord) {
			// RGB5 words occupy the high bits of RGBA8; GP0(02) clears bit 15.
			this.clearColor.r = (clearWord & 0xf8) / 255;
			this.clearColor.g = ((clearWord >>> 8) & 0xf8) / 255;
			this.clearColor.b = ((clearWord >>> 16) & 0xf8) / 255;
		}
		this.pass = encoder.beginRenderPass(this.passDescriptor);
		this.target = texture;
		this.targetSize = gxGpuPair16(texture.width, texture.height);
		this.drawOffset = -1;
		this.boundPipeline = null;
		this.boundSource = null;
		this.boundVertices = null;
		this.scissored = false;
	}

	private bind(texture: GPUTexture, pipeline: GPURenderPipeline, source: GPUBindGroup,
		vertices: GPUBuffer, offset: number, indices: GPUBuffer, drawOffset: number): GPURenderPassEncoder {
		if (texture !== this.target) this.beginPass(texture, 0);
		const pass = this.pass;
		if (pipeline !== this.boundPipeline) {
			pass.setPipeline(pipeline);
			this.boundPipeline = pipeline;
		}
		if (source !== this.boundSource) {
			pass.setBindGroup(0, source);
			this.boundSource = source;
		}
		if (drawOffset !== this.drawOffset) {
			pass.setVertexBuffer(1, this.instanceBuffer, drawOffset);
			this.drawOffset = drawOffset;
		}
		if (vertices !== this.boundVertices || offset !== this.vertexOffset) {
			pass.setVertexBuffer(0, vertices, offset);
			if (vertices !== this.boundVertices) pass.setIndexBuffer(indices, 'uint16');
			this.boundVertices = vertices;
			this.vertexOffset = offset;
		}
		return pass;
	}

	private record(left: number, top: number, mask: number): number {
		const index = this.drawCount++, offset = index * GX_GPU_DRAW_LAYOUT.arrayStride;
		this.placements[offset >>> 2] = gxGpuPair16(left, top);
		this.placements[(offset >>> 2) + 1] = this.targetSize;
		this.instances[offset + 8] = +gxGpuMaskBitSetWhileDrawing(mask);
		return index;
	}

	drawBatch(texture: GPUTexture, source: GPUBindGroup, pipeline: GPURenderPipeline, second: GPURenderPipeline,
		batch: GxGpuPrimitiveBatch, target: GxGpuVramCopyRect, band: number, physical: GxGpuVramCopyRect, skip: number): void {
		if (this.drawCount === this.drawCapacity) this.submit();
		const state = batch.state, offset = this.drawCount * GX_GPU_DRAW_LAYOUT.arrayStride;
		const pass = this.bind(texture, pipeline, source, this.vertexBuffer, batch.vertexOffset, this.indexBuffer,
			state.planes ? offset : 0);
		pass.setScissorRect(physical.left - target.left, physical.top - target.top,
			physical.right - physical.left, physical.bottom - physical.top);
		this.scissored = true;
		const index = this.record(target.left, target.top + band, state.maskBitMode);
		const data = this.instances;
		data[offset + 9] = state.skippedLineParity;
		data[offset + 10] = state.textureMode;
		data[offset + 11] = (state.rawTexture ? DrawFlags.Raw : 0) | (state.dither ? DrawFlags.Dither : 0)
			| (second ? DrawFlags.Split : 0)
			| (state.renderMode === GxGpuRenderMode.ShaderBlend ? DrawFlags.Average : 0)
			| (state.blendMode === GX_GPU_BLEND_MODE_BACKGROUND_PLUS_QUARTER_FOREGROUND ? DrawFlags.Quarter : 0);
		if (state.material === GxGpuMaterial.Textured) {
			const window = state.textureWindow;
			data[offset + 12] = gxGpuTextureWindowAndX(window);
			data[offset + 13] = gxGpuTextureWindowAndY(window);
			data[offset + 14] = gxGpuTextureWindowOrX(window);
			data[offset + 15] = gxGpuTextureWindowOrY(window);
		}
		if (state.planes) pass.draw(3, batch.primitiveCount);
		else pass.drawIndexed(batch.indexCount - skip, 1, batch.firstIndex + skip, 0, index);
		if (second) {
			pass.setPipeline(second);
			this.boundPipeline = second;
			if (state.planes) pass.draw(3, batch.primitiveCount);
			else pass.drawIndexed(batch.indexCount, 1, batch.firstIndex, 0, index);
		}
	}

	reserveTransfer(): void {
		if (this.transfer.baseQuad > GxGpuTransfer.quadCapacity || this.drawCount + this.transfer.draws.length > this.drawCapacity)
			this.submit();
	}

	drawTransfer(textures: GPUTexture[], source: GPUBindGroup, pipeline: GPURenderPipeline, mask: number): void {
		const transfer = this.transfer;
		for (let i = 0; i < transfer.drawCount; ++i) {
			const draw = transfer.draws[i], texture = textures[draw.target];
			const pass = this.bind(texture, pipeline, source, this.transferBuffer, 0, this.quadIndexBuffer, 0);
			if (this.scissored) {
				pass.setScissorRect(0, 0, texture.width, texture.height);
				this.scissored = false;
			}
			const index = this.record(draw.left, draw.top, mask);
			pass.drawIndexed(draw.quadCount * 6, 1, draw.firstQuad * 6, transfer.baseQuad * 4, index);
		}
		transfer.baseQuad += transfer.quadCount;
	}

	submit(): void {
		if (!this.encoder) return;
		const queue = this.backend.device.queue, transfer = this.transfer;
		// Queue writes precede the command buffer. No slot is overwritten
		// while an earlier draw in that command buffer can still address it.
		if (transfer.baseQuad) {
			const bytes = transfer.baseQuad * 32;
			queue.writeBuffer(this.transferBuffer, 0, transfer.vertices.buffer, 0, bytes);
			transfer.baseQuad = 0;
		}
		if (this.drawCount) {
			const bytes = this.drawCount * GX_GPU_DRAW_LAYOUT.arrayStride;
			queue.writeBuffer(this.instanceBuffer, 0, this.instances.buffer, 0, bytes);
			this.drawCount = 0;
		}
		this.buffers[0] = this.outsidePass().finish();
		queue.submit(this.buffers);
		this.encoder = null;
		for (let i = 0; i < this.retired.length; ++i) this.retired[i].destroy();
		this.retired.length = 0;
	}

	dispose(): void {
		this.vertexBuffer.destroy();
		this.indexBuffer.destroy();
		this.instanceBuffer.destroy();
		this.transferBuffer.destroy();
		this.quadIndexBuffer.destroy();
	}
}
