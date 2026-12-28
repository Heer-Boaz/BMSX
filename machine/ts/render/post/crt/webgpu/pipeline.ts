import { crtNoiseTextureBytes, CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT } from '../noise';
import { RGBA8_LINEAR_TEXTURE_PARAMS } from '../../../backend/texture_params';
import type { ColorAttachmentSpec, GPUBackend, PresentPipelineState, RenderGraphPassContext, RenderPassDesc, RenderPassStateRegistry, TextureHandle } from '../../../backend/backend';
import type { RenderPassLibrary } from '../../../backend/pass/library';
import type { WebGPUBackend, WebGPUPassEncoder } from '../../../backend/webgpu/backend';
import { createCrtPassState, createPresentPassState, shouldExecuteAutoCrtPass, shouldExecuteAutoPresentPass, shouldUpdatePresentationHistoryA, shouldUpdatePresentationHistoryB, writeCrtPassState, writePresentationHistoryPassState, writePresentPassState } from '../state';
import fragmentShaderCRTCode from './shaders/crt.frag.wgsl';
import fragmentShaderPresentCode from './shaders/present.frag.wgsl';
import vertexShaderCRTCode from './shaders/crt.vert.wgsl';
import vertexShaderFullscreenCode from '../../webgpu/shaders/fullscreen.vert.wgsl';

const CRT_UNIFORM_FLOATS = 20;

function writeCrtUniforms(out: Float32Array, state: RenderPassStateRegistry['crt']): void {
	const opts = state.options;
	out[0] = state.width;
	out[1] = state.height;
	out[2] = 1 / state.srcWidth;
	out[3] = opts.applyNoise ? 1 : 0;
	if (opts.applyNoise) {
		out[4] = state.noisePhase & (CRT_NOISE_WIDTH - 1);
		out[5] = state.noisePhase >>> 9;
	}
	out[6] = opts.noiseIntensity;
	out[7] = opts.blurIntensity;
	out[8] = opts.colorBleed[0];
	out[9] = opts.colorBleed[1];
	out[10] = opts.colorBleed[2];
	out[11] = opts.applyColorBleed ? 1 : 0;
	out[12] = opts.glowColor[0];
	out[13] = opts.glowColor[1];
	out[14] = opts.glowColor[2];
	out[15] = opts.applyGlow ? 1 : 0;
	out[16] = opts.applyScanlines ? 1 : 0;
	out[17] = opts.applyBlur ? 1 : 0;
	out[18] = opts.applyFringing ? 1 : 0;
	out[19] = opts.applyAperture ? 1 : 0;
}

function createPresentPipeline(device: GPUDevice, layout: GPUBindGroupLayout, targetFormat: GPUTextureFormat): GPURenderPipeline {
	const vertex = device.createShaderModule({ code: vertexShaderFullscreenCode, label: 'webgpu_present_vs' });
	const fragment = device.createShaderModule({ code: fragmentShaderPresentCode, label: 'webgpu_present_fs' });
	return device.createRenderPipeline({
		label: 'webgpu_present',
		layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
		vertex: { module: vertex, entryPoint: 'main' },
		fragment: { module: fragment, entryPoint: 'main', targets: [{ format: targetFormat }] },
		primitive: { topology: 'triangle-list' },
	});
}

export function registerCRT(registry: RenderPassLibrary): void {
	let sourceLayout: GPUBindGroupLayout;
	let sourceSampler: GPUSampler;
	let presentHistoryPipeline: GPURenderPipeline;
	let presentCanvasPipeline: GPURenderPipeline;
	let crtPipeline: GPURenderPipeline;
	let crtBindings: GPUBindGroup;
	let uniformBuffer: GPUBuffer;
	let noiseTexture: GPUTexture;
	const crtUniformScratch = new Float32Array(CRT_UNIFORM_FLOATS);
	const sourceBindings = new WeakMap<GPUTexture, GPUBindGroup>();
	const attachment: ColorAttachmentSpec = { tex: null };
	const passDesc: RenderPassDesc = { label: 'WebGPUFullscreen', color: attachment };

	// Only the source alternates between history slots. Keep one binding
	// per texture for every presentation pass, independent of CRT settings.
	function renderFullscreen(wgpu: WebGPUBackend, pipeline: GPURenderPipeline, source: TextureHandle, target: TextureHandle, effects?: GPUBindGroup): void {
		const texture = source as GPUTexture;
		let bindings = sourceBindings.get(texture);
		if (bindings === undefined) {
			bindings = wgpu.device.createBindGroup({
				layout: sourceLayout,
				entries: [
					{ binding: 0, resource: texture.createView() },
					{ binding: 1, resource: sourceSampler },
				],
			});
			sourceBindings.set(texture, bindings);
		}
		attachment.tex = target;
		const pass = wgpu.beginRenderPass(passDesc) as WebGPUPassEncoder;
		pass.encoder.setPipeline(pipeline);
		pass.encoder.setBindGroup(0, bindings);
		if (effects !== undefined) pass.encoder.setBindGroup(1, effects);
		pass.encoder.draw(3);
		wgpu.endRenderPass(pass);
	}

	function prepareCRT(wgpu: WebGPUBackend): void {
		const device = wgpu.device;
		const layout = device.createBindGroupLayout({
			entries: [
				{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
				{ binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
				{ binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'non-filtering' } },
			],
		});
		crtPipeline = device.createRenderPipeline({
			label: 'webgpu_crt',
			layout: device.createPipelineLayout({ bindGroupLayouts: [sourceLayout, layout] }),
			vertex: { module: device.createShaderModule({ code: vertexShaderCRTCode, label: 'webgpu_crt_vs' }), entryPoint: 'main' },
			fragment: {
				module: device.createShaderModule({ code: fragmentShaderCRTCode, label: 'webgpu_crt_fs' }),
				entryPoint: 'main',
				targets: [{ format: wgpu.canvasFormat }],
			},
			primitive: { topology: 'triangle-list' },
		});
		uniformBuffer = device.createBuffer({ size: crtUniformScratch.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
		noiseTexture = wgpu.createTexture(crtNoiseTextureBytes(), CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT, RGBA8_LINEAR_TEXTURE_PARAMS) as GPUTexture;
		crtBindings = device.createBindGroup({
			layout,
			entries: [
				{ binding: 0, resource: { buffer: uniformBuffer } },
				{ binding: 1, resource: noiseTexture.createView() },
				{ binding: 2, resource: device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat' }) },
			],
		});
	}

	const bootstrap = (backend: GPUBackend) => {
		const wgpu = backend as WebGPUBackend;
		sourceLayout = wgpu.device.createBindGroupLayout({
			entries: [
				{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
				{ binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'non-filtering' } },
			],
		});
		sourceSampler = wgpu.device.createSampler({ magFilter: 'nearest', minFilter: 'nearest', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
		presentHistoryPipeline = createPresentPipeline(wgpu.device, sourceLayout, 'bgra8unorm');
		presentCanvasPipeline = wgpu.canvasFormat === 'bgra8unorm' ? presentHistoryPipeline : createPresentPipeline(wgpu.device, sourceLayout, wgpu.canvasFormat);
		if (registry.presenter.crtActive) prepareCRT(wgpu);
	};

	function writeHistoryState(ctx: RenderGraphPassContext, state: PresentPipelineState, targetSlot: 'frame_history_a' | 'frame_history_b'): void {
		writePresentationHistoryPassState(ctx, state);
		state.targetColorTex = ctx.getTex(targetSlot);
	}

	function renderHistory(backend: GPUBackend, _fbo: unknown, state: PresentPipelineState): void {
		renderFullscreen(backend as WebGPUBackend, presentHistoryPipeline, state.colorTex, state.targetColorTex);
	}

	registry.register({
		id: 'presentation_history_a',
		name: 'PresentationHistoryA (WebGPU)',
		stateOnly: true,
		initialState: createPresentPassState(),
		graph: { reads: ['frame_color', 'device_color'], writes: ['frame_history_a'], writeState: (ctx, state) => writeHistoryState(ctx, state, 'frame_history_a') },
		shouldExecute: shouldUpdatePresentationHistoryA,
		bootstrap,
		teardown: () => {
			if (crtPipeline !== undefined) {
				uniformBuffer.destroy();
				noiseTexture.destroy();
			}
		},
		exec: renderHistory,
	});

	registry.register({
		id: 'presentation_history_b',
		name: 'PresentationHistoryB (WebGPU)',
		stateOnly: true,
		initialState: createPresentPassState(),
		graph: { reads: ['frame_color', 'device_color'], writes: ['frame_history_b'], writeState: (ctx, state) => writeHistoryState(ctx, state, 'frame_history_b') },
		shouldExecute: shouldUpdatePresentationHistoryB,
		exec: renderHistory,
	});

	registry.register({
		id: 'present',
		name: 'Present (WebGPU)',
		present: true,
		initialState: createPresentPassState(),
		graph: { presentInput: 'auto', writeState: writePresentPassState },
		shouldExecute: shouldExecuteAutoPresentPass,
		exec: (backend, _fbo, state: RenderPassStateRegistry['present']) => {
			const wgpu = backend as WebGPUBackend;
			renderFullscreen(wgpu, presentCanvasPipeline, state.colorTex, wgpu.context.getCurrentTexture());
		},
	});

	registry.register({
		id: 'crt',
		name: 'Present/CRT (WebGPU)',
		present: true,
		initialState: createCrtPassState(),
		graph: { presentInput: 'auto', writeState: writeCrtPassState },
		shouldExecute: shouldExecuteAutoCrtPass,
		exec: (backend, _fbo, state: RenderPassStateRegistry['crt']) => {
			const wgpu = backend as WebGPUBackend;
			if (crtPipeline === undefined) prepareCRT(wgpu);
			writeCrtUniforms(crtUniformScratch, state);
			wgpu.device.queue.writeBuffer(uniformBuffer, 0, crtUniformScratch);
			renderFullscreen(wgpu, crtPipeline, state.colorTex, wgpu.context.getCurrentTexture(), crtBindings);
		},
	});
}
