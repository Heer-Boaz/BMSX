import type { vec4arr } from '../../../../common/vector';
import { crtNoiseTextureBytes, CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT } from '../noise';
import { RGBA8_LINEAR_TEXTURE_PARAMS } from '../../../backend/texture_params';
import type { ColorAttachmentSpec, GPUBackend, RenderGraphPassContext, RenderPassDesc, RenderPassStateRegistry, TextureHandle } from '../../../backend/backend';
import type { RenderPassLibrary } from '../../../backend/pass/library';
import type { WebGPUBackend, WebGPUPassEncoder } from '../../../backend/webgpu/backend';
import type { VideoPresenter } from '../../../video_presenter';
import { createCrtPassState, createPresentPassState, shouldExecuteAutoCrtPass, shouldExecuteAutoPresentPass, shouldUpdatePresentationHistoryA, shouldUpdatePresentationHistoryB, writeCrtPassState, writePresentPassState } from '../state';
import fragmentShaderCRTCode from './shaders/crt.frag.wgsl';
import fragmentShaderPresentCode from './shaders/present.frag.wgsl';
import vertexShaderCRTCode from '../../webgpu/shaders/fullscreen.vert.wgsl';
import { DeviceQuantizeMode } from '../../device_quantize/mode';

const CRT_UNIFORM_FLOATS = 24;

type TextureBindCache = {
	texture: GPUTexture | null;
	view: GPUTextureView | null;
	bindGroup: GPUBindGroup | null;
};

function writeCrtUniforms(out: Float32Array, state: RenderPassStateRegistry['crt'], sourceTexelX: number, sourceTexelY: number): void {
	out[0] = state.srcWidth;
	out[1] = state.srcHeight;
	out[2] = sourceTexelX;
	out[3] = sourceTexelY;
	const opts = state.options;
	if (opts.applyNoise) {
		out[4] = state.noisePhase & (CRT_NOISE_WIDTH - 1);
		out[14] = state.noisePhase >>> 9;
	}
	out[5] = opts.applyNoise ? 1 : 0;
	out[6] = opts.applyColorBleed ? 1 : 0;
	out[7] = opts.applyScanlines ? 1 : 0;
	out[8] = opts.applyBlur ? 1 : 0;
	out[9] = opts.applyGlow ? 1 : 0;
	out[10] = opts.applyFringing ? 1 : 0;
	out[11] = opts.applyAperture ? 1 : 0;
	out[12] = opts.noiseIntensity;
	out[13] = opts.blurIntensity;
	out[16] = opts.colorBleed[0];
	out[17] = opts.colorBleed[1];
	out[18] = opts.colorBleed[2];
	out[20] = opts.glowColor[0];
	out[21] = opts.glowColor[1];
	out[22] = opts.glowColor[2];
}

function createPresentPipeline(device: GPUDevice, layout: GPUBindGroupLayout, targetFormat: GPUTextureFormat): GPURenderPipeline {
	const vertex = device.createShaderModule({ code: vertexShaderCRTCode, label: 'webgpu_present_vs' });
	const fragment = device.createShaderModule({ code: fragmentShaderPresentCode, label: 'webgpu_present_fs' });
	return device.createRenderPipeline({
		label: 'webgpu_present',
		layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
		vertex: { module: vertex, entryPoint: 'main' },
		fragment: { module: fragment, entryPoint: 'main', targets: [{ format: targetFormat }] },
		primitive: { topology: 'triangle-list' },
	});
}

function createCrtPipeline(device: GPUDevice, layout: GPUBindGroupLayout, targetFormat: GPUTextureFormat): GPURenderPipeline {
	const vertex = device.createShaderModule({ code: vertexShaderCRTCode, label: 'webgpu_crt_vs' });
	const fragment = device.createShaderModule({ code: fragmentShaderCRTCode, label: 'webgpu_crt_fs' });
	return device.createRenderPipeline({
		label: 'webgpu_crt',
		layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
		vertex: { module: vertex, entryPoint: 'main' },
		fragment: { module: fragment, entryPoint: 'main', targets: [{ format: targetFormat }] },
		primitive: { topology: 'triangle-list' },
	});
}

function createPresentBindGroupLayout(device: GPUDevice): GPUBindGroupLayout {
	return device.createBindGroupLayout({
		entries: [
			{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
			{ binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
		],
	});
}

function createCrtBindGroupLayout(device: GPUDevice): GPUBindGroupLayout {
	return device.createBindGroupLayout({
		entries: [
			{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
			{ binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
			{ binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
			{ binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
		],
	});
}

function presentBindGroupForTexture(device: GPUDevice, layout: GPUBindGroupLayout, sampler: GPUSampler, cache: TextureBindCache, texture: GPUTexture): GPUBindGroup {
	if (cache.texture !== texture) {
		cache.texture = texture;
		cache.view = texture.createView();
		cache.bindGroup = device.createBindGroup({
			layout,
			entries: [
				{ binding: 0, resource: cache.view },
				{ binding: 1, resource: sampler },
			],
		});
	}
	return cache.bindGroup as GPUBindGroup;
}

function crtBindGroupForTexture(device: GPUDevice, layout: GPUBindGroupLayout, uniformBuffer: GPUBuffer, sampler: GPUSampler, cache: TextureBindCache, texture: GPUTexture, noiseView: GPUTextureView): GPUBindGroup {
	if (cache.texture !== texture) {
		cache.texture = texture;
		cache.view = texture.createView();
		cache.bindGroup = device.createBindGroup({
			layout,
			entries: [
				{ binding: 0, resource: { buffer: uniformBuffer } },
				{ binding: 1, resource: cache.view },
				{ binding: 2, resource: sampler },
				{ binding: 3, resource: noiseView },
			],
		});
	}
	return cache.bindGroup as GPUBindGroup;
}

const QUADRANT_CLEAR: vec4arr = [0, 0, 0, 1];

function renderFullscreen(backend: GPUBackend, pipeline: GPURenderPipeline, bindGroup: GPUBindGroup, target: GPUTexture, clear?: vec4arr): void {
	const wgpu = backend as WebGPUBackend;
	const passDesc: RenderPassDesc = { label: 'WebGPUFullscreen', color: { tex: target, clear } as ColorAttachmentSpec };
	const pass = wgpu.beginRenderPass(passDesc) as WebGPUPassEncoder;
	const encoder = pass.encoder;
	encoder.setPipeline(pipeline);
	encoder.setBindGroup(0, bindGroup);
	encoder.draw(3);
	wgpu.endRenderPass(pass);
}

function currentFrameSourceTexture(ctx: RenderGraphPassContext, presenter: VideoPresenter): TextureHandle {
	return ctx.deviceColorEnabled && presenter.deviceQuantizeMode !== DeviceQuantizeMode.None ? ctx.getTex('device_color') : ctx.getTex('frame_color');
}

export function registerCRT(registry: RenderPassLibrary): void {
	let presentLayout: GPUBindGroupLayout;
	let crtLayout: GPUBindGroupLayout;
	let presentHistoryPipeline: GPURenderPipeline;
	let presentCanvasPipeline: GPURenderPipeline;
	let crtPipeline: GPURenderPipeline;
	let sampler: GPUSampler;
	let crtSampler: GPUSampler;
	let uniformBuffer: GPUBuffer;
	let noiseTexture: GPUTexture;
	let noiseView: GPUTextureView;
	let crtSourceWidth = 0;
	let crtSourceHeight = 0;
	let crtSourceTexelX = 0;
	let crtSourceTexelY = 0;
	// Nearest sampling makes every CRT term except fringing constant within a
	// source-pixel quadrant: the CRT pipeline shades a 2x source-resolution
	// target once per quadrant and a nearest present draw scales it to the output.
	let quadrantTexture: GPUTexture;
	const crtUniformScratch = new Float32Array(CRT_UNIFORM_FLOATS);
	const historyACache: TextureBindCache = { texture: null, view: null, bindGroup: null };
	const historyBCache: TextureBindCache = { texture: null, view: null, bindGroup: null };
	const presentCache: TextureBindCache = { texture: null, view: null, bindGroup: null };
	const crtCache: TextureBindCache = { texture: null, view: null, bindGroup: null };
	const upscaleCache: TextureBindCache = { texture: null, view: null, bindGroup: null };

	const bootstrap = (backend: GPUBackend) => {
		const wgpu = backend as WebGPUBackend;
		presentLayout = createPresentBindGroupLayout(wgpu.device);
		crtLayout = createCrtBindGroupLayout(wgpu.device);
		presentHistoryPipeline = createPresentPipeline(wgpu.device, presentLayout, 'bgra8unorm');
		presentCanvasPipeline = createPresentPipeline(wgpu.device, presentLayout, wgpu.canvasFormat);
		crtPipeline = createCrtPipeline(wgpu.device, crtLayout, 'bgra8unorm');
		sampler = wgpu.device.createSampler({ magFilter: 'nearest', minFilter: 'nearest', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
		// The blur tap magnifies linearly; the CRT shader biases its nearest taps into minification.
		crtSampler = wgpu.device.createSampler({ magFilter: 'linear', minFilter: 'nearest', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
		uniformBuffer = wgpu.device.createBuffer({ size: CRT_UNIFORM_FLOATS * Float32Array.BYTES_PER_ELEMENT, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
	};

	function writeHistoryState(ctx: RenderGraphPassContext, state: RenderPassStateRegistry['presentation_history_a'] | RenderPassStateRegistry['presentation_history_b'], targetSlot: 'frame_history_a' | 'frame_history_b'): void {
		const presenter = ctx.presenter;
		state.width = presenter.offscreenCanvasSize.x;
		state.height = presenter.offscreenCanvasSize.y;
		state.srcWidth = presenter.offscreenCanvasSize.x;
		state.srcHeight = presenter.offscreenCanvasSize.y;
		state.colorTex = currentFrameSourceTexture(ctx, presenter);
		state.targetColorTex = ctx.getTex(targetSlot);
	}

	registry.register({
		id: 'presentation_history_a',
		name: 'PresentationHistoryA (WebGPU)',
		stateOnly: true,
		initialState: createPresentPassState(),
		graph: { reads: ['frame_color', 'device_color'], writes: ['frame_history_a'], writeState: (ctx, state) => writeHistoryState(ctx, state as RenderPassStateRegistry['presentation_history_a'], 'frame_history_a') },
		shouldExecute: shouldUpdatePresentationHistoryA,
		bootstrap,
		teardown: () => {
			uniformBuffer.destroy();
			if (noiseTexture !== undefined) noiseTexture.destroy();
			if (quadrantTexture !== undefined) quadrantTexture.destroy();
		},
		exec: (backend, _fbo, state: RenderPassStateRegistry['presentation_history_a']) => {
			const wgpu = backend as WebGPUBackend;
			const bindGroup = presentBindGroupForTexture(wgpu.device, presentLayout, sampler, historyACache, state.colorTex as GPUTexture);
			renderFullscreen(backend, presentHistoryPipeline, bindGroup, state.targetColorTex as GPUTexture);
		},
	});

	registry.register({
		id: 'presentation_history_b',
		name: 'PresentationHistoryB (WebGPU)',
		stateOnly: true,
		initialState: createPresentPassState(),
		graph: { reads: ['frame_color', 'device_color'], writes: ['frame_history_b'], writeState: (ctx, state) => writeHistoryState(ctx, state as RenderPassStateRegistry['presentation_history_b'], 'frame_history_b') },
		shouldExecute: shouldUpdatePresentationHistoryB,
		exec: (backend, _fbo, state: RenderPassStateRegistry['presentation_history_b']) => {
			const wgpu = backend as WebGPUBackend;
			const bindGroup = presentBindGroupForTexture(wgpu.device, presentLayout, sampler, historyBCache, state.colorTex as GPUTexture);
			renderFullscreen(backend, presentHistoryPipeline, bindGroup, state.targetColorTex as GPUTexture);
		},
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
			const bindGroup = presentBindGroupForTexture(wgpu.device, presentLayout, sampler, presentCache, state.colorTex as GPUTexture);
			renderFullscreen(backend, presentCanvasPipeline, bindGroup, wgpu.context.getCurrentTexture());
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
			if (crtSourceWidth !== state.srcWidth || crtSourceHeight !== state.srcHeight) {
				crtSourceWidth = state.srcWidth;
				crtSourceHeight = state.srcHeight;
				crtSourceTexelX = 1 / state.srcWidth;
				crtSourceTexelY = 1 / state.srcHeight;
				if (quadrantTexture !== undefined) quadrantTexture.destroy();
				quadrantTexture = wgpu.createColorTexture({ width: state.srcWidth * 2, height: state.srcHeight * 2 }) as GPUTexture;
			}
			writeCrtUniforms(crtUniformScratch, state, crtSourceTexelX, crtSourceTexelY);
			wgpu.device.queue.writeBuffer(uniformBuffer, 0, crtUniformScratch);
			if (noiseTexture === undefined) {
				noiseTexture = wgpu.createTexture(crtNoiseTextureBytes(), CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT, RGBA8_LINEAR_TEXTURE_PARAMS) as GPUTexture;
				noiseView = noiseTexture.createView();
			}
			const bindGroup = crtBindGroupForTexture(wgpu.device, crtLayout, uniformBuffer, crtSampler, crtCache, state.colorTex as GPUTexture, noiseView);
			renderFullscreen(backend, crtPipeline, bindGroup, quadrantTexture, QUADRANT_CLEAR);
			const upscaleBindGroup = presentBindGroupForTexture(wgpu.device, presentLayout, sampler, upscaleCache, quadrantTexture);
			renderFullscreen(backend, presentCanvasPipeline, upscaleBindGroup, wgpu.context.getCurrentTexture());
		},
	});
}
