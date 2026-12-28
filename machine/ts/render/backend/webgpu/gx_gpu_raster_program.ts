import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import { GX_GPU_BLEND_MODE_BACKGROUND_MINUS_FOREGROUND } from 'bmsx-spec/gx/gp0';
import {
	GX_GPU_SOLID_VERTEX_BYTES, GX_GPU_WIDE_VERTEX_BYTES, GX_GPU_POLYGON_VERTEX_BYTES,
	GX_GPU_SHADED_TEXTURE_VERTEX_BYTES, GX_GPU_TRIANGLE_CORNERS_BYTES, GxGpuMaterial, GxGpuRenderMode,
	type GxGpuPrimitiveBatch,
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
const FORMATS = [
	{ entryPoint: 'vs_solid', vertices: SOLID, planes: 0, material: GxGpuMaterial.Solid },
	{ entryPoint: 'vs_textured', vertices: SPRITE, planes: 0, material: GxGpuMaterial.Textured },
	{ entryPoint: 'vs_line', vertices: LINE, planes: 0, material: GxGpuMaterial.Line },
	{ entryPoint: 'vs_color', vertices: POLYGON, planes: 1, material: GxGpuMaterial.Solid },
	{ entryPoint: 'vs_uv', vertices: POLYGON, planes: 2, material: GxGpuMaterial.Textured },
	{ entryPoint: 'vs_shaded_texture', vertices: SHADED_TEXTURE, planes: 3, material: GxGpuMaterial.Textured },
];

// Each pair differs only in the destination mask test. Mixed uses the
// texture STP bit as the destination coefficient, so it needs no second pass.
const enum Output { Replace, ReplaceChecked, Add, AddChecked, Subtract, SubtractChecked, Mixed }
const BLENDS: GPUBlendState[] = [
	undefined, GX_GPU_CHECK_MASK,
	{ color: { operation: 'add', srcFactor: 'one', dstFactor: 'one' }, alpha: {} },
	{ color: { operation: 'add', srcFactor: 'one-minus-dst-alpha', dstFactor: 'one' }, alpha: GX_GPU_CHECK_MASK.alpha },
	{ color: { operation: 'reverse-subtract', srcFactor: 'one', dstFactor: 'one' }, alpha: {} },
	{ color: { operation: 'reverse-subtract', srcFactor: 'one-minus-dst-alpha', dstFactor: 'one' }, alpha: GX_GPU_CHECK_MASK.alpha },
	{ color: { operation: 'add', srcFactor: 'one', dstFactor: 'src-alpha' }, alpha: {} },
];

export type GxGpuRasterPipelines = {
	sourceLayout: GPUBindGroupLayout;
	formats: GPURenderPipeline[][];
};

// Compile only vertex formats and fixed-function blend equations. Texture
// and drawing modes travel in the draw stream, not in new pipelines at first use.
export async function compileGxGpuRasterPipelines(device: GPUDevice, yMask: number): Promise<GxGpuRasterPipelines> {
	const sourceLayout = device.createBindGroupLayout({
		entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} }],
	});
	const layout = device.createPipelineLayout({ bindGroupLayouts: [sourceLayout] });
	const module = device.createShaderModule({ label: 'gx_gpu_raster', code: words + position + raster });
	const formats = await Promise.all(FORMATS.map(({ entryPoint, vertices, planes, material }) => {
		const textured = material === GxGpuMaterial.Textured;
		const vertex = { module, entryPoint, buffers: [vertices, planes ? TRIANGLE_DRAW : GX_GPU_DRAW_LAYOUT] };
		const outputs = textured ? BLENDS.length : Output.Mixed;
		const pipelines: Promise<GPURenderPipeline>[] = [];
		for (let output = 0; output < outputs; ++output) {
			pipelines.push(device.createRenderPipelineAsync({
				label: `gx_gpu_raster_${entryPoint}_${output}`, layout, vertex,
				fragment: {
					module, entryPoint: 'fs_main',
					constants: {
						xMask: GX_GPU_VRAM_X_ADDRESS_PERIOD - 1, yMask, planes,
						line: +(material === GxGpuMaterial.Line), textured: +textured,
						transparent: +(output >= Output.Add && output < Output.Mixed),
					},
					targets: [{ format: 'rgba8unorm', blend: BLENDS[output] }],
				},
			}));
		}
		return Promise.all(pipelines);
	}));
	return { sourceLayout, formats };
}

export class GxGpuRasterPrograms {
	constructor(private readonly targets: WebGpuGxGpuDrawTargets) {}

	readonly draw = (batch: GxGpuPrimitiveBatch, target: number, band: number, physical: GxGpuVramCopyRect, skip: number): void => {
		const state = batch.state, targets = this.targets;
		const format = state.planes ? state.planes + 2 : state.material;
		const pipelines = targets.backend.gxGpuRaster.formats[format];
		const check = +gxGpuMaskBitCheckBeforeDraw(state.maskBitMode);
		let first = pipelines[Output.Replace + check];
		let second: GPURenderPipeline = null;
		if (state.renderMode === GxGpuRenderMode.Hardware && state.material === GxGpuMaterial.Textured) {
			first = pipelines[Output.Mixed];
		} else if (state.renderMode === GxGpuRenderMode.Hardware || state.renderMode === GxGpuRenderMode.TwoPass) {
			const blend = state.blendMode === GX_GPU_BLEND_MODE_BACKGROUND_MINUS_FOREGROUND ? Output.Subtract : Output.Add;
			if (state.renderMode === GxGpuRenderMode.TwoPass) second = pipelines[blend + check];
			else first = pipelines[blend + check];
		}
		targets.stream.drawBatch(targets.textures[target], targets.source, first, second, batch,
			targets.regions.entries[target].bounds, band, physical, skip);
	};
}
