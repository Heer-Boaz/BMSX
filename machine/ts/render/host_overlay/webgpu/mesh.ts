import {
	HostMeshBuffers, HostMeshPositionBuffers, HostMeshSceneTargets, HostMeshShader,
	hostMeshReflected, writeHostMeshClipMatrix, type HostMesh, type HostMeshScene, type HostMeshTarget,
} from '../mesh';
import type { WebGPUBackend } from '../../backend/webgpu/backend';
import type { GxGpuDrawStream } from '../../backend/webgpu/gx_gpu_stream';
import type { HostBitmapTextures } from '../bitmap';
import shader from './shaders/host_mesh.wgsl';

type MeshBuffers = {
	positions: GPUBuffer;
	source: Float32Array;
	uvs: GPUBuffer;
	indices: GPUBuffer;
	indexFormat: GPUIndexFormat;
};

type MeshTarget = HostMeshTarget & {
	color: GPUTexture;
	depth: GPUTexture;
	pass: GPURenderPassDescriptor;
	instances: GPUBuffer;
};

// A model-to-clip matrix and RGBA/gain per instance. FirstInstance selects
// one tightly packed record without dynamic uniform offsets or 256-byte pads.
const INSTANCE_FLOATS = 20;
const INSTANCE_LAYOUT: GPUVertexBufferLayout = {
	arrayStride: INSTANCE_FLOATS * 4, stepMode: 'instance',
	attributes: [
		{ shaderLocation: 2, offset: 0, format: 'float32x4' },
		{ shaderLocation: 3, offset: 16, format: 'float32x4' },
		{ shaderLocation: 4, offset: 32, format: 'float32x4' },
		{ shaderLocation: 5, offset: 48, format: 'float32x4' },
		{ shaderLocation: 6, offset: 64, format: 'float32x4' },
	],
};

export class WebGPUHostMeshScenes {
	readonly targets: HostMeshSceneTargets<MeshTarget>;
	private readonly positions: HostMeshPositionBuffers<GPUBuffer>;
	private readonly meshes: HostMeshBuffers<MeshBuffers>;
	private readonly module: GPUShaderModule;
	private readonly layouts: GPUPipelineLayout[];
	private readonly pipelines: GPURenderPipeline[] = [];
	private scratch = new Float32Array(0);

	constructor(private readonly backend: WebGPUBackend, private readonly commands: GxGpuDrawStream,
		imageLayout: GPUBindGroupLayout, private readonly bitmaps: Pick<HostBitmapTextures<{ group: GPUBindGroup }>, 'get'>) {
		const device = backend.device;
		this.layouts = [
			device.createPipelineLayout({ bindGroupLayouts: [] }),
			device.createPipelineLayout({ bindGroupLayouts: [imageLayout] }),
		];
		this.module = device.createShaderModule({ label: 'host_mesh', code: shader });
		this.positions = new HostMeshPositionBuffers(source => this.uploadVertices(source), buffer => buffer.destroy());
		this.meshes = new HostMeshBuffers(mesh => this.createMesh(mesh), buffers => {
			buffers.indices?.destroy();
			buffers.uvs?.destroy();
			this.positions.release(buffers.source);
		});
		this.targets = new HostMeshSceneTargets((width, height) => {
			const size = { width, height };
			const color = device.createTexture({
				size, format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
			});
			const depth = device.createTexture({ size, format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT });
			const pass: GPURenderPassDescriptor = {
				label: 'host_mesh',
				colorAttachments: [{ view: backend.textureView(color), loadOp: 'clear', storeOp: 'store' }],
				depthStencilAttachment: { view: depth.createView(), depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'discard' },
			};
			return { width, height, color, depth, pass, instances: null };
		}, (target, scene) => this.render(target, scene), target => {
			// A second layer can draw the same scene at another density.
			// Its first target must survive until the shared canvas submit.
			commands.retire(target.color);
			commands.retire(target.depth);
			if (target.instances) commands.retire(target.instances);
		});
	}

	private pipeline(mesh: HostMesh, face: number): GPURenderPipeline {
		const key = (mesh.layered ? 9 : 0) + mesh.shader * 3 + face;
		if (this.pipelines[key]) return this.pipelines[key];
		const module = this.module, textured = mesh.shader !== HostMeshShader.Color;
		const buffers: GPUVertexBufferLayout[] = [INSTANCE_LAYOUT, {
			arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }],
		}];
		if (textured) buffers.push({ arrayStride: 8, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x2' }] });
		const fragment = !textured ? 'fragment_main' : mesh.shader === HostMeshShader.Texture ? 'fragment_textured' : 'fragment_gx_textured';
		return this.pipelines[key] = this.backend.device.createRenderPipeline({
			label: 'host_mesh', layout: this.layouts[+textured],
			vertex: { module, entryPoint: textured ? 'vertex_textured' : 'vertex_main', buffers },
			fragment: { module, entryPoint: fragment, targets: [{ format: 'rgba8unorm',
				blend: mesh.layered ? { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
					alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } : undefined }] },
			primitive: { frontFace: face === 1 ? 'cw' : 'ccw', cullMode: face === 2 ? 'none' : 'back' },
			depthStencil: { format: 'depth32float', depthWriteEnabled: !mesh.layered, depthCompare: mesh.layered ? 'greater-equal' : 'greater' },
		});
	}

	private uploadVertices(source: Float32Array): GPUBuffer {
		const buffer = this.backend.device.createBuffer({ size: source.byteLength, usage: GPUBufferUsage.VERTEX, mappedAtCreation: true });
		new Float32Array(buffer.getMappedRange()).set(source);
		buffer.unmap();
		return buffer;
	}

	private createMesh(mesh: HostMesh): MeshBuffers {
		const positions = this.positions.retain(mesh.positions);
		const uvs = mesh.texture ? this.uploadVertices(mesh.texture.uvs) : null;
		const indexFormat = mesh.indexComponentType === 5125 ? 'uint32' : 'uint16';
		let indices: GPUBuffer = null;
		if (mesh.indices) {
			// Byte indices widen directly in mapped GPU storage, once.
			const Type = indexFormat === 'uint32' ? Uint32Array : Uint16Array;
			indices = this.backend.device.createBuffer({
				size: (mesh.indices.length * Type.BYTES_PER_ELEMENT + 3) & ~3,
				usage: GPUBufferUsage.INDEX, mappedAtCreation: true,
			});
			new Type(indices.getMappedRange()).set(mesh.indices);
			indices.unmap();
		}
		return { positions, source: mesh.positions, uvs, indices, indexFormat };
	}

	private render(target: MeshTarget, scene: HostMeshScene): void {
		const count = scene.instances.length, words = count * INSTANCE_FLOATS;
		if (count && (!target.instances || target.instances.size < words * 4)) {
			target.instances?.destroy();
			let capacity = 1;
			while (capacity < count) capacity *= 2;
			const length = capacity * INSTANCE_FLOATS;
			if (length > this.scratch.length) this.scratch = new Float32Array(length);
			target.instances = this.backend.device.createBuffer({
				size: length * 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
			});
		}
		const scratch = this.scratch;
		for (let i = 0; i < count; ++i) {
			const instance = scene.instances[i], mesh = instance.mesh, base = i * INSTANCE_FLOATS;
			writeHostMeshClipMatrix(scratch, scene, instance, base);
			scratch[base + 16] = mesh.red;
			scratch[base + 17] = mesh.green;
			scratch[base + 18] = mesh.blue;
			scratch[base + 19] = mesh.alpha;
		}
		const pass = this.commands.outsidePass().beginRenderPass(target.pass);
		if (count) {
			this.backend.device.queue.writeBuffer(target.instances, 0, scratch.buffer, 0, words * 4);
			pass.setVertexBuffer(0, target.instances);
		}
		for (let i = 0; i < count;) {
			const instance = scene.instances[i], mesh = instance.mesh, geometry = this.meshes.get(mesh);
			const face = mesh.doubleSided ? 2 : +hostMeshReflected(instance);
			// Only consecutive instances with identical culling can share a
			// draw. In particular layered surfaces stay in painter order.
			let end = i + 1;
			while (end < count && scene.instances[end].mesh === mesh
				&& (mesh.doubleSided || +hostMeshReflected(scene.instances[end]) === face)) ++end;
			pass.setPipeline(this.pipeline(mesh, face));
			pass.setVertexBuffer(1, geometry.positions);
			if (mesh.texture) {
				pass.setBindGroup(0, this.bitmaps.get(mesh.texture.bitmap).group);
				pass.setVertexBuffer(2, geometry.uvs);
			}
			if (geometry.indices) {
				pass.setIndexBuffer(geometry.indices, geometry.indexFormat);
				pass.drawIndexed(mesh.drawCount, end - i, 0, 0, i);
			} else pass.draw(mesh.drawCount, end - i, 0, i);
			i = end;
		}
		pass.end();
	}

	dispose(): void {
		this.targets.dispose();
		this.meshes.dispose();
	}
}
