import type { WebGPUBackend } from '../../backend/webgpu/backend';
import type { GxGpuDrawStream } from '../../backend/webgpu/gx_gpu_stream';
import { GX_GPU_DISPLAY_SHADER, type GxGpuDisplay } from '../../backend/webgpu/gx_gpu_display';
import type { Host2DPipelineState } from '../../presentation_chain';
import { HostAtlasTextures, type HostAtlas } from '../atlas';
import { HostBitmapTextures } from '../bitmap';
import { HostOverlayClipState } from '../clip';
import type { HostOverlayFrame } from '../overlay_queue';
import { HOST_OVERLAY_INSTANCE_FLOAT_BYTES, HostOverlayQuadStream } from '../quad_stream';
import { WebGPUHostMeshScenes } from './mesh';
import vertex from './shaders/host_overlay.vert.wgsl';
import fragment from './shaders/host_overlay.frag.wgsl';

type Image = { texture: GPUTexture; group: GPUBindGroup };

// The overlay and menu share pipelines and images. Their vertex data and
// logical sizes stay in separate slots until the frame is submitted.
class Layer {
	readonly stream = new HostOverlayQuadStream();
	readonly clip = new HostOverlayClipState();
	readonly images: GPUBindGroup[] = [];
	buffer: GPUBuffer;
	uniforms: GPUBindGroup;
}

export class WebGPUHostOverlay {
	private readonly pipeline: GPURenderPipeline;
	private readonly imageLayout: GPUBindGroupLayout;
	private readonly uniformLayout: GPUBindGroupLayout;
	private readonly atlases: HostAtlasTextures<Image>;
	private readonly bitmaps: HostBitmapTextures<Image>;
	private readonly sources = new WeakMap<GPUTexture, GPUBindGroup>();
	private readonly layers: Layer[] = [];
	private readonly viewport = new Float32Array(4);
	private meshes: WebGPUHostMeshScenes;

	constructor(private readonly backend: WebGPUBackend, private readonly commands: GxGpuDrawStream,
		private readonly display: GxGpuDisplay) {
		const device = backend.device, visibility = GPUShaderStage.FRAGMENT;
		const atlasLayout = device.createBindGroupLayout({ entries: [
			{ binding: 0, visibility, texture: {} },
			{ binding: 1, visibility, sampler: {} },
			{ binding: 2, visibility, sampler: {} },
		] });
		this.imageLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility, texture: {} }] });
		this.uniformLayout = device.createBindGroupLayout({ entries: [
			{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: {} },
			{ binding: 1, visibility, buffer: { hasDynamicOffset: true } },
		] });
		this.pipeline = device.createRenderPipeline({
			label: 'webgpu_host_overlay',
			layout: device.createPipelineLayout({ bindGroupLayouts: [atlasLayout, this.imageLayout, this.uniformLayout] }),
			vertex: {
				module: device.createShaderModule({ code: vertex }),
				buffers: [
					{
						arrayStride: HOST_OVERLAY_INSTANCE_FLOAT_BYTES, stepMode: 'instance',
						attributes: [
							{ shaderLocation: 0, offset: 0, format: 'float32x2' },
							{ shaderLocation: 1, offset: 8, format: 'float32x2' },
							{ shaderLocation: 2, offset: 16, format: 'float32x2' },
							{ shaderLocation: 3, offset: 24, format: 'float32x2' },
							{ shaderLocation: 4, offset: 32, format: 'float32x2' },
							{ shaderLocation: 6, offset: 40, format: 'float32x4' },
							{ shaderLocation: 7, offset: 56, format: 'float32' },
						],
					},
					{
						arrayStride: 4, stepMode: 'instance',
						attributes: [{ shaderLocation: 5, offset: 0, format: 'uint32' }],
					},
				],
			},
			fragment: {
				module: device.createShaderModule({ code: GX_GPU_DISPLAY_SHADER + fragment }),
				targets: [{ format: backend.canvasFormat, blend: {
					color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
					alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
				} }],
			},
		});
		const nearest = device.createSampler();
		const glyph = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
		this.atlases = new HostAtlasTextures(atlas => {
			const texture = backend.createSampledTexture(atlas.pixels, atlas.width, atlas.height, atlas.srgb ? 'rgba8unorm-srgb' : 'rgba8unorm');
			const group = device.createBindGroup({ layout: atlasLayout, entries: [
				{ binding: 0, resource: texture.createView() },
				{ binding: 1, resource: nearest },
				{ binding: 2, resource: glyph },
			] });
			return { texture, group };
		}, image => image.texture.destroy());
		this.bitmaps = new HostBitmapTextures(image => {
			const texture = backend.createSampledTexture(image.pixels, image.width, image.height);
			return { texture, group: this.source(texture) };
		}, (entry, image) => device.queue.writeTexture({ texture: entry.texture }, image.pixels,
			{ bytesPerRow: image.width * 4 }, { width: image.width, height: image.height }),
		entry => commands.retire(entry.texture));
	}

	private source(texture: GPUTexture): GPUBindGroup {
		let group = this.sources.get(texture);
		if (!group) {
			group = this.backend.device.createBindGroup({ layout: this.imageLayout,
				entries: [{ binding: 0, resource: this.backend.textureView(texture) }] });
			this.sources.set(texture, group);
		}
		return group;
	}

	prepare(index: number, state: Host2DPipelineState, frame: HostOverlayFrame): void {
		const layer = this.layers[index] ??= new Layer();
		const stream = layer.stream;
		stream.reset(state.overlayWidth, state.overlayHeight);
		for (let i = 0; i < frame.commandCount; ++i) stream.appendEntry(frame.commandKinds[i], frame.commandRefs[i]);
		layer.images.length = stream.batchCount;
		if (!stream.count) return;

		// One buffer per slot: viewport uniform, float instances, texture kinds.
		const device = this.backend.device, viewport = this.viewport;
		const floatBytes = stream.count * HOST_OVERLAY_INSTANCE_FLOAT_BYTES;
		const kindBytes = stream.count * Uint32Array.BYTES_PER_ELEMENT;
		if (!layer.buffer || layer.buffer.size < viewport.byteLength + floatBytes + kindBytes) {
			let capacity = 1;
			while (capacity < stream.count) capacity *= 2;
			layer.buffer?.destroy();
			layer.buffer = device.createBuffer({
				label: 'host_overlay_instances',
				size: viewport.byteLength + capacity * (HOST_OVERLAY_INSTANCE_FLOAT_BYTES + Uint32Array.BYTES_PER_ELEMENT),
				usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
			});
			layer.uniforms = device.createBindGroup({ layout: this.uniformLayout,
				entries: [
					{ binding: 0, resource: { buffer: layer.buffer, size: viewport.byteLength } },
					{ binding: 1, resource: this.display.binding },
				] });
		}
		const scaleX = state.width / state.overlayWidth, scaleY = state.height / state.overlayHeight;
		viewport[0] = state.overlayWidth;
		viewport[1] = state.overlayHeight;
		viewport[2] = scaleX;
		viewport[3] = scaleY;
		device.queue.writeBuffer(layer.buffer, 0, viewport);
		device.queue.writeBuffer(layer.buffer, viewport.byteLength, stream.floatData.buffer, 0, floatBytes);
		device.queue.writeBuffer(layer.buffer, viewport.byteLength + floatBytes, stream.textureKinds.buffer, 0, kindBytes);
		layer.clip.reset(state.overlayWidth, state.overlayHeight, state.width, state.height);

		// Even on a hold, cached mesh targets are live from here until submit.
		// A later batch can request the same scene at another density.
		this.commands.outsidePass();
		const source = this.source(state.frameTexture as GPUTexture);
		for (let i = 0; i < stream.batchCount; ++i) {
			const batch = stream.batches[i];
			if (batch.scene !== undefined) {
				this.meshes ??= new WebGPUHostMeshScenes(this.backend, this.commands, this.imageLayout, this.bitmaps);
				const scale = batch.meshScale;
				layer.images[i] = this.source(this.meshes.targets.get(batch.scene, scaleX * scale, scaleY * scale).color);
			} else {
				layer.images[i] = batch.bitmap === undefined ? source : this.bitmaps.get(batch.bitmap).group;
			}
		}
	}

	draw(pass: GPURenderPassEncoder, index: number): void {
		const layer = this.layers[index], stream = layer.stream, clip = layer.clip;
		if (!stream.count) return;
		pass.setPipeline(this.pipeline);
		pass.setBindGroup(2, layer.uniforms, this.display.offset, 0, 1);
		pass.setVertexBuffer(0, layer.buffer, this.viewport.byteLength);
		pass.setVertexBuffer(1, layer.buffer, this.viewport.byteLength + stream.count * HOST_OVERLAY_INSTANCE_FLOAT_BYTES);
		let image: GPUBindGroup, atlas: HostAtlas;
		for (let i = 0; i < stream.batchCount; ++i) {
			const batch = stream.batches[i];
			const end = i + 1 < stream.batchCount ? stream.batches[i + 1].start : stream.count;
			clip.set(batch.clip);
			if (end === batch.start || clip.left === clip.right || clip.top === clip.bottom) continue;
			if (atlas !== batch.atlas) {
				atlas = batch.atlas;
				pass.setBindGroup(0, this.atlases.get(atlas).group);
			}
			if (image !== layer.images[i]) {
				image = layer.images[i];
				pass.setBindGroup(1, image);
			}
			pass.setScissorRect(clip.left, clip.top, clip.right - clip.left, clip.bottom - clip.top);
			pass.draw(6, end - batch.start, 0, batch.start);
		}
	}

	dispose(): void {
		this.meshes?.dispose();
		this.bitmaps.dispose();
		this.atlases.dispose();
		for (const layer of this.layers) layer.buffer?.destroy();
	}
}
