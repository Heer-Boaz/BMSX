import type { WebGPUBackend } from '../../../backend/webgpu/backend';
import { GX_GPU_DISPLAY_SHADER, type GxGpuDisplay } from '../../../backend/webgpu/gx_gpu_display';
import type { CRTPipelineState } from '../../../presentation_chain';
import { crtNoiseTextureBytes, CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT } from '../noise';
import { CRT_UNIFORM_BYTES } from '../state';
import crtFragment from './shaders/crt.frag.wgsl';
import crtVertex from './shaders/crt.vert.wgsl';
import presentFragment from './shaders/present.frag.wgsl';
import fullscreenVertex from '../../webgpu/shaders/fullscreen.vert.wgsl';

type CRT = { pipeline: GPURenderPipeline; effects: GPUBindGroup };

export class WebGPUDisplay {
	private readonly plain: GPURenderPipeline;
	private readonly variants = new Array<CRT>(4);
	private readonly attachment: GPURenderPassColorAttachment = { view: null, loadOp: 'clear', storeOp: 'store' };
	private readonly pass: GPURenderPassDescriptor = { colorAttachments: [this.attachment] };
	private signal: CRT;
	private vertex: GPUShaderModule;
	private fragment: GPUShaderModule;
	private crt: CRT;
	private noise: GPUTexture;
	private uniforms: GPUBuffer;
	private source: GPUBindGroup;

	constructor(private readonly backend: WebGPUBackend, private readonly display: GxGpuDisplay) {
		const device = backend.device;
		this.plain = device.createRenderPipeline({
			label: 'webgpu_present',
			layout: device.createPipelineLayout({ bindGroupLayouts: [this.display.layout] }),
			vertex: { module: device.createShaderModule({ code: fullscreenVertex }) },
			fragment: { module: device.createShaderModule({ code: GX_GPU_DISPLAY_SHADER + presentFragment }), targets: [{ format: backend.canvasFormat }] },
		});
	}

	private createCRT(stage: 'direct' | 'signal' | 'screen', noise: boolean): CRT {
		const backend = this.backend, device = backend.device;
		this.vertex ??= device.createShaderModule({ code: crtVertex });
		this.fragment ??= device.createShaderModule({ code: GX_GPU_DISPLAY_SHADER + crtFragment });
		this.uniforms ??= device.createBuffer({ size: CRT_UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
		const bindings: GPUBindGroupLayoutEntry[] = [
			{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} },
		];
		const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: { buffer: this.uniforms } }];
		if (noise) {
			this.noise ??= backend.createSampledTexture(crtNoiseTextureBytes(), CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT, 'r8unorm');
			bindings.push({ binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
				{ binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'non-filtering' } });
			entries.push({ binding: 1, resource: backend.textureView(this.noise) },
				{ binding: 2, resource: device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat' }) });
		}
		const layout = device.createBindGroupLayout({ entries: bindings });
		const pipeline = device.createRenderPipeline({
			label: 'webgpu_crt_' + stage,
			layout: device.createPipelineLayout({ bindGroupLayouts: [this.display.layout, layout] }),
			vertex: { module: this.vertex },
			fragment: {
				module: this.fragment, entryPoint: stage === 'signal' ? 'signal' : noise ? 'noisy' : 'main',
				constants: stage === 'screen' ? { fromSignal: 1 } : undefined,
				targets: [{ format: stage === 'signal' ? 'rgba8unorm' : backend.canvasFormat }],
			},
		});
		return { pipeline, effects: device.createBindGroup({ layout, entries }) };
	}

	prepare(texture: GPUTexture): void {
		this.source = this.display.source(texture);
		this.crt = null;
	}

	prepareCRT(encoder: GPUCommandEncoder, state: CRTPipelineState): void {
		const target = state.signalTex as GPUTexture | null;
		const slot = (target ? 2 : 0) | +state.applyNoise;
		this.crt = this.variants[slot] ??= this.createCRT(target ? 'screen' : 'direct', state.applyNoise);
		this.backend.device.queue.writeBuffer(this.uniforms, 0, state.uniforms);
		let source = state.colorTex as GPUTexture;
		if (target) {
			const signal = this.signal ??= this.createCRT('signal', false);
			this.attachment.view = this.backend.textureView(target);
			const pass = encoder.beginRenderPass(this.pass);
			pass.setPipeline(signal.pipeline);
			pass.setBindGroup(0, this.display.source(source), this.display.offset, 0, 1);
			pass.setBindGroup(1, signal.effects);
			pass.draw(3);
			pass.end();
			source = target;
		}
		this.source = this.display.source(source);
	}

	draw(pass: GPURenderPassEncoder): void {
		pass.setPipeline(this.crt ? this.crt.pipeline : this.plain);
		pass.setBindGroup(0, this.source, this.display.offset, 0, 1);
		if (this.crt) pass.setBindGroup(1, this.crt.effects);
		pass.draw(3);
	}

	dispose(): void {
		this.uniforms?.destroy();
		this.noise?.destroy();
	}
}
