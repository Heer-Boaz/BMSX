import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import { GX_GPU_SKIPPED_LINE_NONE } from '../../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_SOLID_VERTEX_BYTES, GX_GPU_WIDE_VERTEX_BYTES, GxGpuMaterial, GxGpuRenderMode,
	type GxGpuBatchState, type GxGpuPrimitiveBatch,
} from '../gx_gpu_geometry';
import { gxGpuMaskBitCheckBeforeDraw } from '../gx_gpu_render_rules';
import type { GxGpuVramCopyRect } from '../gx_gpu_vram_rect';
import { GX_GPU_CHECK_MASK, type WebGpuGxGpuDrawTargets } from './gx_gpu_draw_targets';
import { GX_GPU_DRAW_LAYOUT } from './gx_gpu_stream';
import position from './shaders/gx_gpu_raster_position.wgsl';
import raster from './shaders/gx_gpu_raster.wgsl';
import words from './shaders/gx_gpu_words.wgsl';

const SOLID: GPUVertexBufferLayout = {
	arrayStride: GX_GPU_SOLID_VERTEX_BYTES,
	attributes: [
		{ shaderLocation: 0, offset: 0, format: 'float32x2' },
		{ shaderLocation: 1, offset: 8, format: 'uint8x4' },
	],
};
const WIDE: GPUVertexBufferLayout = {
	arrayStride: GX_GPU_WIDE_VERTEX_BYTES,
	attributes: [
		{ shaderLocation: 0, offset: 0, format: 'sint16x2' },
		{ shaderLocation: 1, offset: 4, format: 'uint8x4' },
		{ shaderLocation: 2, offset: 8, format: 'sint16x4' },
		{ shaderLocation: 3, offset: 16, format: 'uint16x4' },
	],
};

function hardwareBlend(state: GxGpuBatchState, check: boolean): GPUBlendState {
	const mixed = state.renderMode === GxGpuRenderMode.Hardware && state.material === GxGpuMaterial.Textured;
	return {
		color: {
			operation: state.blendMode === 2 ? 'reverse-subtract' : 'add',
			srcFactor: check ? 'one-minus-dst-alpha' : 'one',
			dstFactor: mixed ? 'src-alpha' : 'one',
		},
		alpha: check ? GX_GPU_CHECK_MASK.alpha : {},
	};
}

// The WebGPU pipeline key includes the blend equation and destination
// mask test. E2 uses integer AND/OR for all texture windows.
const SOURCES = 4 + 3 * 3;
const OUTPUTS = 1 + 4 + 1 + 3;
export class GxGpuRasterPrograms {
	private readonly pipelines = new Array<GPURenderPipeline>(SOURCES * OUTPUTS * 2 * 2);
	private readonly layout: GPUPipelineLayout;
	private readonly module: GPUShaderModule;

	constructor(private readonly targets: WebGpuGxGpuDrawTargets) {
		const device = targets.backend.device;
		this.layout = device.createPipelineLayout({ bindGroupLayouts: [targets.sourceLayout] });
		this.module = device.createShaderModule({ label: 'gx_gpu_raster', code: words + position + raster });
	}

	private select(state: GxGpuBatchState, transparent: boolean): GPURenderPipeline {
		const textured = state.material === GxGpuMaterial.Textured;
		const line = state.material === GxGpuMaterial.Line;
		const interlaced = state.skippedLineParity !== GX_GPU_SKIPPED_LINE_NONE;
		const check = gxGpuMaskBitCheckBeforeDraw(state.maskBitMode);
		const split = state.renderMode === GxGpuRenderMode.TwoPass;
		const half = state.renderMode === GxGpuRenderMode.ShaderBlend;
		const source = textured ? 4 + state.textureMode * 3 + (state.rawTexture ? 2 : +state.dither) : +line * 2 + +state.dither;
		const output = split ? 5 + (transparent ? state.blendMode : 0)
			: state.renderMode === GxGpuRenderMode.Opaque ? 0 : 1 + state.blendMode;
		const key = (source * OUTPUTS + output) * 4 + +interlaced * 2 + +check;
		const pipeline = this.pipelines[key];
		if (pipeline) return pipeline;
		let blend: GPUBlendState;
		if (transparent || state.renderMode === GxGpuRenderMode.Hardware) blend = hardwareBlend(state, check);
		else if (check && !half) blend = GX_GPU_CHECK_MASK;
		const module = this.module;
		return this.pipelines[key] = this.targets.backend.device.createRenderPipeline({
			label: `gx_gpu_raster_${key}`, layout: this.layout,
			vertex: {
				module, entryPoint: textured ? 'vs_textured' : line ? 'vs_line' : 'vs_solid',
				buffers: [textured || line ? WIDE : SOLID, GX_GPU_DRAW_LAYOUT],
			},
			fragment: {
				module, entryPoint: 'fs_main',
				constants: {
					xMask: GX_GPU_VRAM_X_ADDRESS_PERIOD - 1, yMask: this.targets.backend.gxGpuVramTextureRowMask,
					line: +line, textured: +textured, textureMode: state.textureMode, raw: +state.rawTexture,
					dither: +state.dither, interlaced: +interlaced, checkMask: +check,
					split: +split, transparent: +transparent, average: +half,
					quarter: +(state.blendMode === 3 && (!split || transparent)),
				},
				targets: [{ format: 'rgba8unorm', blend }],
			},
		});
	}

	readonly draw = (batch: GxGpuPrimitiveBatch, target: number, band: number, physical: GxGpuVramCopyRect, skip: number): void => {
		const state = batch.state, targets = this.targets;
		const first = this.select(state, false);
		const second = state.renderMode === GxGpuRenderMode.TwoPass ? this.select(state, true) : null;
		targets.stream.drawBatch(targets.textures[target], targets.source, first, second, batch,
			targets.regions.entries[target].bounds, band, physical, skip);
	};
}
