import type { WebGPUBackend } from '../../../backend/webgpu/backend';
import { createGxGpuDisplayLayout, GX_GPU_DISPLAY_SHADER, type GxGpuDisplay } from '../../../backend/webgpu/gx_gpu_display';
import type { CRTPipelineState } from '../../../presentation_chain';
import { crtNoiseTextureBytes, CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT } from '../noise';
import { CRT_UNIFORM_BYTES } from '../state';
import crtFragment from './shaders/crt.frag.wgsl';
import crtVertex from './shaders/crt.vert.wgsl';
import presentFragment from './shaders/present.frag.wgsl';
import fullscreenVertex from '../../webgpu/shaders/fullscreen.vert.wgsl';

export type WebGPUDisplayPrograms = {
	sourceLayout: GPUBindGroupLayout;
	plain: GPURenderPipeline;
	signal: GPURenderPipeline;
	crt: GPURenderPipeline[];
};

export async function compileDisplayPrograms(device: GPUDevice, format: GPUTextureFormat): Promise<WebGPUDisplayPrograms> {
	const sourceLayout = createGxGpuDisplayLayout(device);
	const vertex = { module: device.createShaderModule({ code: crtVertex }) };
	const module = device.createShaderModule({ code: GX_GPU_DISPLAY_SHADER + crtFragment });
	const uniforms = { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} };
	const standard = device.createBindGroupLayout({ entries: [uniforms] });
	const noisy = device.createBindGroupLayout({ entries: [
		uniforms, { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
		{ binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'non-filtering' } },
	] });
	const mainLayout = device.createPipelineLayout({ bindGroupLayouts: [sourceLayout, standard] });
	const noisyLayout = device.createPipelineLayout({ bindGroupLayouts: [sourceLayout, noisy] });
	const targets = [{ format }];
	const [plain, signal, ...crt] = await Promise.all([
		device.createRenderPipelineAsync({
			label: 'webgpu_present',
			layout: device.createPipelineLayout({ bindGroupLayouts: [sourceLayout] }),
			vertex: { module: device.createShaderModule({ code: fullscreenVertex }) },
			fragment: { module: device.createShaderModule({ code: GX_GPU_DISPLAY_SHADER + presentFragment }), targets },
		}),
		device.createRenderPipelineAsync({
			label: 'webgpu_crt_signal', layout: mainLayout, vertex,
			fragment: { module, entryPoint: 'signal', targets: [{ format: 'rgba8unorm' }] },
		}),
		// Slots 0/1 sample the game; 2/3 sample the blurred signal. Only the
		// noisy entry needs the grain texture and sampler.
		...[0, 1, 2, 3].map(slot => device.createRenderPipelineAsync({
			label: slot & 2 ? 'webgpu_crt_screen' : 'webgpu_crt_direct',
			layout: slot & 1 ? noisyLayout : mainLayout, vertex,
			fragment: {
				module, entryPoint: slot & 1 ? 'noisy' : 'main',
				constants: slot & 2 ? { fromSignal: 1 } : undefined, targets,
			},
		})),
	]);
	return { sourceLayout, plain, signal, crt };
}

export class WebGPUDisplay {
	private readonly attachment: GPURenderPassColorAttachment = { view: null, loadOp: 'clear', storeOp: 'store' };
	private readonly pass: GPURenderPassDescriptor = { colorAttachments: [this.attachment] };
	private readonly uniforms: GPUBuffer;
	private readonly standard: GPUBindGroup;
	private noisy: GPUBindGroup;
	private noise: GPUTexture;
	private pipeline: GPURenderPipeline;
	private effects: GPUBindGroup;
	private source: GPUBindGroup;

	constructor(private readonly backend: WebGPUBackend, private readonly display: GxGpuDisplay) {
		const device = backend.device;
		this.uniforms = device.createBuffer({ size: CRT_UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
		this.standard = device.createBindGroup({
			layout: backend.displayPrograms.signal.getBindGroupLayout(1),
			entries: [{ binding: 0, resource: { buffer: this.uniforms } }],
		});
	}

	private createNoiseGroup(): GPUBindGroup {
		const backend = this.backend, device = backend.device;
		this.noise = backend.createSampledTexture(crtNoiseTextureBytes(), CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT, 'r8unorm');
		return device.createBindGroup({
			layout: this.pipeline.getBindGroupLayout(1),
			entries: [
				{ binding: 0, resource: { buffer: this.uniforms } },
				{ binding: 1, resource: backend.textureView(this.noise) },
				{ binding: 2, resource: device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat' }) },
			],
		});
	}

	prepare(texture: GPUTexture): void {
		this.source = this.display.source(texture);
		this.pipeline = this.backend.displayPrograms.plain;
		this.effects = null;
	}

	prepareCRT(encoder: GPUCommandEncoder, state: CRTPipelineState): void {
		const target = state.signalTex as GPUTexture | null;
		const programs = this.backend.displayPrograms;
		this.pipeline = programs.crt[(target ? 2 : 0) | +state.applyNoise];
		this.effects = state.applyNoise ? this.noisy ??= this.createNoiseGroup() : this.standard;
		this.backend.device.queue.writeBuffer(this.uniforms, 0, state.uniforms);
		let source = state.colorTex as GPUTexture;
		if (target) {
			this.attachment.view = this.backend.textureView(target);
			const pass = encoder.beginRenderPass(this.pass);
			pass.setPipeline(programs.signal);
			pass.setBindGroup(0, this.display.source(source), this.display.offset, 0, 1);
			pass.setBindGroup(1, this.standard);
			pass.draw(3);
			pass.end();
			source = target;
		}
		this.source = this.display.source(source);
	}

	draw(pass: GPURenderPassEncoder): void {
		pass.setPipeline(this.pipeline);
		pass.setBindGroup(0, this.source, this.display.offset, 0, 1);
		if (this.effects) pass.setBindGroup(1, this.effects);
		pass.draw(3);
	}

	dispose(): void {
		this.uniforms.destroy();
		this.noise?.destroy();
	}
}
