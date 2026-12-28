import type { WebGPUBackend } from '../../../backend/webgpu/backend';
import type { CRTPipelineState } from '../../../presentation_chain';
import { crtNoiseTextureBytes, CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT } from '../noise';
import crtFragment from './shaders/crt.frag.wgsl';
import crtVertex from './shaders/crt.vert.wgsl';
import presentFragment from './shaders/present.frag.wgsl';
import fullscreenVertex from '../../webgpu/shaders/fullscreen.vert.wgsl';

type CRT = { pipeline: GPURenderPipeline; effects: GPUBindGroup };

export class WebGPUDisplay {
	private readonly sourceLayout: GPUBindGroupLayout;
	private readonly sampler: GPUSampler;
	private readonly sources = new WeakMap<GPUTexture, GPUBindGroup>();
	private readonly plain: GPURenderPipeline;
	private readonly variants = new Array<CRT>(2);
	private vertex: GPUShaderModule;
	private fragment: GPUShaderModule;
	private crt: CRT;
	private noise: GPUTexture;
	private uniforms: GPUBuffer;
	private readonly values = new Float32Array(20);
	private source: GPUBindGroup;

	constructor(private readonly backend: WebGPUBackend) {
		const device = backend.device;
		this.sourceLayout = device.createBindGroupLayout({ entries: [
			{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
			{ binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'non-filtering' } },
		] });
		this.sampler = device.createSampler();
		this.plain = device.createRenderPipeline({
			label: 'webgpu_present',
			layout: device.createPipelineLayout({ bindGroupLayouts: [this.sourceLayout] }),
			vertex: { module: device.createShaderModule({ code: fullscreenVertex }) },
			fragment: { module: device.createShaderModule({ code: presentFragment }), targets: [{ format: backend.canvasFormat }] },
		});
	}

	private createCRT(noise: boolean): CRT {
		const backend = this.backend, device = backend.device;
		this.vertex ??= device.createShaderModule({ code: crtVertex });
		this.fragment ??= device.createShaderModule({ code: crtFragment });
		this.uniforms ??= device.createBuffer({ size: this.values.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
		const bindings: GPUBindGroupLayoutEntry[] = [
			{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} },
		];
		const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: { buffer: this.uniforms } }];
		if (noise) {
			this.noise = backend.createSampledTexture(crtNoiseTextureBytes(), CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT);
			bindings.push({ binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
				{ binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'non-filtering' } });
			entries.push({ binding: 1, resource: this.noise.createView() },
				{ binding: 2, resource: device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat' }) });
		}
		const layout = device.createBindGroupLayout({ entries: bindings });
		const pipeline = device.createRenderPipeline({
			label: 'webgpu_crt',
			layout: device.createPipelineLayout({ bindGroupLayouts: [this.sourceLayout, layout] }),
			vertex: { module: this.vertex },
			fragment: { module: this.fragment, entryPoint: noise ? 'noisy' : 'main', targets: [{ format: backend.canvasFormat }] },
		});
		return { pipeline, effects: device.createBindGroup({ layout, entries }) };
	}

	prepare(texture: GPUTexture, crt?: CRTPipelineState): void {
		const backend = this.backend, device = backend.device;
		let source = this.sources.get(texture);
		if (!source) {
			source = device.createBindGroup({ layout: this.sourceLayout, entries: [
				{ binding: 0, resource: backend.textureView(texture) },
				{ binding: 1, resource: this.sampler },
			] });
			this.sources.set(texture, source);
		}
		this.source = source;
		if (!crt) {
			this.crt = null;
			return;
		}
		const opts = crt.options, out = this.values;
		this.crt = this.variants[+opts.applyNoise] ??= this.createCRT(opts.applyNoise);
		out[0] = crt.width;
		out[1] = crt.height;
		out[2] = 1 / crt.srcWidth;
		if (opts.applyNoise) {
			out[4] = crt.noisePhase & (CRT_NOISE_WIDTH - 1);
			out[5] = crt.noisePhase >>> 9;
		}
		out[6] = opts.noiseIntensity;
		out[7] = opts.blurIntensity;
		out[8] = opts.colorBleed[0];
		out[9] = opts.colorBleed[1];
		out[10] = opts.colorBleed[2];
		out[11] = +opts.applyColorBleed;
		out[12] = opts.glowColor[0];
		out[13] = opts.glowColor[1];
		out[14] = opts.glowColor[2];
		out[15] = +opts.applyGlow;
		out[16] = +opts.applyScanlines;
		out[17] = +opts.applyBlur;
		out[18] = +opts.applyFringing;
		out[19] = +opts.applyAperture;
		device.queue.writeBuffer(this.uniforms, 0, out);
	}

	draw(pass: GPURenderPassEncoder): void {
		pass.setPipeline(this.crt ? this.crt.pipeline : this.plain);
		pass.setBindGroup(0, this.source);
		if (this.crt) pass.setBindGroup(1, this.crt.effects);
		pass.draw(3);
	}

	dispose(): void {
		this.uniforms?.destroy();
		this.noise?.destroy();
	}
}
