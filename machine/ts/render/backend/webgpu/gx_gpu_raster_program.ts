import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import { GX_GPU_SKIPPED_LINE_NONE } from '../../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_SOLID_VERTEX_BYTES, GX_GPU_WIDE_VERTEX_BYTES, GX_GPU_POLYGON_VERTEX_BYTES,
	GX_GPU_SHADED_TEXTURE_VERTEX_BYTES, GX_GPU_TRIANGLE_CORNERS_BYTES, GX_GPU_RASTER_SOURCES, GxGpuMaterial, GxGpuRenderMode,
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
const LINE: GPUVertexBufferLayout = {
	arrayStride: GX_GPU_WIDE_VERTEX_BYTES,
	attributes: [
		{ shaderLocation: 0, offset: 0, format: 'sint16x2' },
		{ shaderLocation: 1, offset: 4, format: 'uint8x4' },
		{ shaderLocation: 2, offset: 8, format: 'sint16x4' },
		{ shaderLocation: 3, offset: 16, format: 'uint16x4' },
	],
};

const SPRITE: GPUVertexBufferLayout = {
	arrayStride: GX_GPU_WIDE_VERTEX_BYTES,
	attributes: [
		{ shaderLocation: 0, offset: 0, format: 'sint16x2' },
		{ shaderLocation: 1, offset: 4, format: 'uint8x4' },
		{ shaderLocation: 2, offset: 8, format: 'float32x2' },
		{ shaderLocation: 3, offset: 16, format: 'uint16x4' },
	],
};
// Locations 4..6 belong to the per-draw placement, mask and window.
const PLANE_ATTRIBUTES: GPUVertexAttribute[] = [
	{ shaderLocation: 0, offset: 0, format: 'sint16x4' },
	{ shaderLocation: 1, offset: 8, format: 'uint8x4' },
	{ shaderLocation: 2, offset: 12, format: 'uint16x4' },
	{ shaderLocation: 3, offset: 20, format: 'uint16x4' },
	{ shaderLocation: 7, offset: 28, format: 'uint16x4' },
];
const POLYGON: GPUVertexBufferLayout = {
	arrayStride: GX_GPU_POLYGON_VERTEX_BYTES + GX_GPU_TRIANGLE_CORNERS_BYTES, stepMode: 'instance',
	attributes: [...PLANE_ATTRIBUTES, { shaderLocation: 10, offset: GX_GPU_POLYGON_VERTEX_BYTES, format: 'sint16x4' }],
};
const SHADED_TEXTURE: GPUVertexBufferLayout = {
	arrayStride: GX_GPU_SHADED_TEXTURE_VERTEX_BYTES + GX_GPU_TRIANGLE_CORNERS_BYTES, stepMode: 'instance',
	attributes: [
		...PLANE_ATTRIBUTES,
		{ shaderLocation: 8, offset: 36, format: 'uint16x4' },
		{ shaderLocation: 9, offset: 44, format: 'uint16x2' },
		{ shaderLocation: 10, offset: GX_GPU_SHADED_TEXTURE_VERTEX_BYTES, format: 'sint16x4' },
	],
};
const TRIANGLE_DRAW: GPUVertexBufferLayout = { arrayStride: 0, attributes: GX_GPU_DRAW_LAYOUT.attributes };
const LAYOUTS = [SOLID, SPRITE, LINE, POLYGON, POLYGON, SHADED_TEXTURE];
const VERTEX_ENTRY = ['vs_solid', 'vs_textured', 'vs_line', 'vs_color', 'vs_uv', 'vs_shaded_texture'];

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
const OUTPUTS = 1 + 4 + 1 + 3;
export class GxGpuRasterPrograms {
	private readonly pipelines = new Array<GPURenderPipeline>(GX_GPU_RASTER_SOURCES * OUTPUTS * 2 * 2);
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
		const source = state.rasterSource;
		const output = split ? 5 + (transparent ? state.blendMode : 0)
			: state.renderMode === GxGpuRenderMode.Opaque ? 0 : 1 + state.blendMode;
		const key = (source * OUTPUTS + output) * 4 + +interlaced * 2 + +check;
		const pipeline = this.pipelines[key];
		if (pipeline) return pipeline;
		let blend: GPUBlendState;
		if (transparent || state.renderMode === GxGpuRenderMode.Hardware) blend = hardwareBlend(state, check);
		else if (check && !half) blend = GX_GPU_CHECK_MASK;
		const module = this.module;
		const format = state.planes ? state.planes + 2 : state.material;
		return this.pipelines[key] = this.targets.backend.device.createRenderPipeline({
			label: `gx_gpu_raster_${key}`, layout: this.layout,
			vertex: {
				module, entryPoint: VERTEX_ENTRY[format],
				buffers: [LAYOUTS[format], state.planes ? TRIANGLE_DRAW : GX_GPU_DRAW_LAYOUT],
			},
			fragment: {
				module, entryPoint: 'fs_main',
				constants: {
					xMask: GX_GPU_VRAM_X_ADDRESS_PERIOD - 1, yMask: this.targets.backend.gxGpuVramTextureRowMask,
					line: +line, planes: state.planes, textured: +textured, textureMode: state.textureMode, raw: +state.rawTexture,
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
