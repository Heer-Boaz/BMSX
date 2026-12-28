import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import {
	GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA, GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB,
	GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA, GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB,
	GX_GPU_PCRTC_SCANOUT_DRAW_NONE, GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA,
	type GxGpuPcrtcScanout,
} from '../../../machine/devices/gx/gpu_pcrtc';
import { GX_GPU_SCANOUT_CIRCUIT_BYTES, GxGpuScanoutRect, writeGxGpuScanoutCircuit } from '../gx_gpu_scanout';
import type { WebGpuGxGpuDrawTargets } from './gx_gpu_draw_targets';
import scanoutShader from './shaders/gx_gpu_scanout.wgsl';
import vramRead from './shaders/gx_gpu_vram_read.wgsl';
import words from './shaders/gx_gpu_words.wgsl';

const SOURCE_BLEND: GPUBlendState = {
	color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
	alpha: { srcFactor: 'zero', dstFactor: 'one' },
};
const CONSTANT_BLEND: GPUBlendState = {
	color: { srcFactor: 'constant', dstFactor: 'one-minus-constant' },
	alpha: {},
};

export class GxGpuScanout {
	private readonly uniform: GPUBuffer;
	private readonly group: GPUBindGroup;
	private readonly layout: GPUPipelineLayout;
	private readonly module: GPUShaderModule;
	private readonly pipelines = new Array<GPURenderPipeline>(3 * 2 * 2);
	private readonly upload = new Uint32Array(2 * GX_GPU_SCANOUT_CIRCUIT_BYTES / 4);
	private readonly circuits = [this.upload.subarray(0, this.upload.length / 2), this.upload.subarray(this.upload.length / 2)];
	private readonly rect = new GxGpuScanoutRect();
	private readonly color = { r: 0, g: 0, b: 0, a: 1 };
	private readonly blendConstant = { r: 0, g: 0, b: 0, a: 0 };
	// BGCOLOR or a covering circuit defines every pixel. A load would
	// ask a tiler to import the old frame even for an opaque scanout.
	private readonly attachment: GPURenderPassColorAttachment = {
		view: null, clearValue: this.color, loadOp: 'clear', storeOp: 'store',
	};
	private readonly passDescriptor: GPURenderPassDescriptor = { colorAttachments: [this.attachment] };
	private revision = -1;
	private field = -1;

	constructor(private readonly targets: WebGpuGxGpuDrawTargets) {
		const device = targets.backend.device;
		const circuits = device.createBindGroupLayout({
			entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: {} }],
		});
		this.uniform = device.createBuffer({ size: this.upload.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
		this.group = device.createBindGroup({ layout: circuits, entries: [{ binding: 0, resource: { buffer: this.uniform } }] });
		this.layout = device.createPipelineLayout({ bindGroupLayouts: [targets.backend.gxPrograms.readLayout, circuits] });
		this.module = device.createShaderModule({ label: 'gx_gpu_scanout', code: words + vramRead + scanoutShader });
	}

	private drawCircuit(pass: GPURenderPassEncoder, scanout: GxGpuPcrtcScanout, index: number, path: number): void {
		// The display is opaque. Source alpha still participates in PMODE
		// color composition without replacing the display's alpha channel.
		if (path === GX_GPU_PCRTC_SCANOUT_DRAW_NONE || path === GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA) return;
		const circuit = scanout.circuits[index];
		const source = path === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB || path === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA;
		const constant = path === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB || path === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA;
		const key = (source ? 4 : constant ? 8 : 0) + (scanout.interlaced ? 2 : 0) + +circuit.linearSampling;
		let pipeline = this.pipelines[key];
		if (!pipeline) {
			const backend = this.targets.backend, module = this.module;
			pipeline = this.pipelines[key] = backend.device.createRenderPipeline({
				label: `gx_gpu_scanout_${key}`, layout: this.layout,
				vertex: { module, entryPoint: 'vs_main' },
				fragment: {
					module, entryPoint: 'fs_main',
					constants: {
						linearSampling: +circuit.linearSampling, interlaced: +scanout.interlaced,
						pitch: GX_GPU_VRAM_X_ADDRESS_PERIOD, addressMask: backend.gxGpuVramPhysicalWordMask,
					},
					targets: [{ format: 'rgba8unorm', blend: source ? SOURCE_BLEND : constant ? CONSTANT_BLEND : undefined }],
				},
			});
		}
		pass.setPipeline(pipeline);
		if (constant) pass.setBlendConstant(this.blendConstant);
		const rect = this.rect;
		rect.set(scanout, circuit);
		pass.setScissorRect(rect.left, rect.top, rect.width, rect.height);
		pass.draw(3, 1, 0, index);
	}

	draw(texture: GPUTexture, scanout: GxGpuPcrtcScanout): void {
		const targets = this.targets, backend = targets.backend;
		const field = scanout.interlaced ? scanout.field : -1;
		if (this.revision !== scanout.revision || this.field !== field) {
			writeGxGpuScanoutCircuit(this.circuits[0], scanout, scanout.circuits[0], scanout.circuit1OutputPath);
			writeGxGpuScanoutCircuit(this.circuits[1], scanout, scanout.circuits[1], scanout.circuit2OutputPath);
			backend.device.queue.writeBuffer(this.uniform, 0, this.upload);
			const rgb = scanout.backgroundColor;
			this.color.r = (rgb & 255) / 255;
			this.color.g = (rgb >>> 8 & 255) / 255;
			this.color.b = (rgb >>> 16 & 255) / 255;
			this.blendConstant.r = this.blendConstant.g = this.blendConstant.b = scanout.blendAlpha / 255;
			this.revision = scanout.revision;
			this.field = field;
		}
		this.attachment.view = backend.textureView(texture);
		const pass = targets.stream.outsidePass().beginRenderPass(this.passDescriptor);
		pass.setBindGroup(0, targets.read());
		pass.setBindGroup(1, this.group);
		this.drawCircuit(pass, scanout, 1, scanout.circuit2OutputPath);
		this.drawCircuit(pass, scanout, 0, scanout.circuit1OutputPath);
		pass.end();
	}

	dispose(): void {
		this.uniform.destroy();
	}
}
