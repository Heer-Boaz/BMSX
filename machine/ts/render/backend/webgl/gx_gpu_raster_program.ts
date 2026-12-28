import { GX_GPU_SKIPPED_LINE_NONE } from '../../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_SOLID_VERTEX_BYTES, GX_GPU_WIDE_VERTEX_BYTES, GX_GPU_POLYGON_VERTEX_BYTES,
	GX_GPU_SHADED_TEXTURE_VERTEX_BYTES, GX_GPU_RASTER_SOURCES, GxGpuMaterial, GxGpuRenderMode,
	type GxGpuBatchState, type GxGpuGeometry, type GxGpuPrimitiveBatch,
} from '../gx_gpu_geometry';
import {
	GX_GPU_VERTEX_COORD_PERIOD, gxGpuTextureWindowAndX, gxGpuTextureWindowAndY, gxGpuTextureWindowOrX, gxGpuTextureWindowOrY,
} from '../gx_gpu_render_rules';
import type { GxGpuVramCopyRect } from '../gx_gpu_vram_rect';
import type { WebGLGxGpuDrawTargets } from './gx_gpu_draw_targets';
import vertex from './shaders/gx_gpu_raster.vert.glsl';
import fragment from './shaders/gx_gpu_raster.frag.glsl';
import words from './shaders/gx_gpu_words.glsl';

const VIEWPORT = GX_GPU_VERTEX_COORD_PERIOD * 2;
const FRAGMENT_SHADER = fragment.replace('#include "gx_gpu_words.glsl"', words);
// All strides are multiples of a solid vertex. Prebind one VAO per
// possible offset, shared by the RGB-only and UV-only plane layouts.
const VAO_BASE = [0, 1, 3, 5, 5, 8];
const OUTPUTS = 5; // single or split, each with normal or quarter weight, and sampled half
const FIELDS = 2;

class GxGpuRasterProgram {
	readonly control: WebGLUniformLocation;
	readonly origin: WebGLUniformLocation;
	readonly textureWindow: WebGLUniformLocation;
	readonly blendClass: WebGLUniformLocation;
	maskBitMode = -1;
	skippedLineParity = -1;
	left = -1;
	top = -1;
	window = -1;

	constructor(gl: WebGL2RenderingContext, readonly id: WebGLProgram) {
		this.control = gl.getUniformLocation(id, 'u_control');
		this.origin = gl.getUniformLocation(id, 'u_origin');
		this.textureWindow = gl.getUniformLocation(id, 'u_textureWindow');
		this.blendClass = gl.getUniformLocation(id, 'u_blendClass');
	}

	bind(targets: WebGLGxGpuDrawTargets, state: GxGpuBatchState, target: GxGpuVramCopyRect, band: number): void {
		const backend = targets.backend, gl = backend.gl;
		backend.useProgram(this.id);
		if (this.maskBitMode !== state.maskBitMode || this.skippedLineParity !== state.skippedLineParity) {
			this.maskBitMode = state.maskBitMode;
			this.skippedLineParity = state.skippedLineParity;
			gl.uniform2i(this.control, this.maskBitMode, this.skippedLineParity);
		}
		if (this.origin && (this.left !== target.left || this.top !== target.top + band)) {
			this.left = target.left;
			this.top = target.top + band;
			gl.uniform2i(this.origin, this.left, this.top);
		}
		if (this.textureWindow && this.window !== state.textureWindow) {
			this.window = state.textureWindow;
			gl.uniform4i(this.textureWindow, gxGpuTextureWindowAndX(this.window), gxGpuTextureWindowAndY(this.window),
				gxGpuTextureWindowOrX(this.window), gxGpuTextureWindowOrY(this.window));
		}
	}
}

export class GxGpuRasterPrograms {
	private readonly vertexShaders: WebGLShader[];
	private readonly programs = new Array<GxGpuRasterProgram>(GX_GPU_RASTER_SOURCES * OUTPUTS * FIELDS);
	private readonly vertexBuffer: WebGLBuffer;
	private readonly indexBuffer: WebGLBuffer;
	private readonly vaos: WebGLVertexArrayObject[];

	constructor(private readonly targets: WebGLGxGpuDrawTargets, private readonly defines: string) {
		const backend = targets.backend, gl = backend.gl;
		this.vertexShaders = [GxGpuMaterial.Solid, GxGpuMaterial.Textured, GxGpuMaterial.Line,
			GxGpuMaterial.Solid, GxGpuMaterial.Textured, GxGpuMaterial.Textured].map((material, i) =>
			backend.compileShader(gl.VERTEX_SHADER, vertex, 'gx_gpu_raster', 'vs',
				`#define GX_GPU_RASTER_VIEWPORT_EXTENT ${VIEWPORT}
#define GX_GPU_TEXTURED ${+(material === GxGpuMaterial.Textured)}
#define GX_GPU_LINE ${+(material === GxGpuMaterial.Line)}
#define GX_GPU_PLANES ${Math.max(0, i - 2)}
`));
		this.vertexBuffer = gl.createBuffer();
		this.indexBuffer = gl.createBuffer();
		this.vaos = [];
		const strides = [GX_GPU_SOLID_VERTEX_BYTES, GX_GPU_WIDE_VERTEX_BYTES, GX_GPU_WIDE_VERTEX_BYTES,
			GX_GPU_POLYGON_VERTEX_BYTES, GX_GPU_SHADED_TEXTURE_VERTEX_BYTES];
		for (const [format, stride] of strides.entries()) {
			for (let bias = 0; bias < stride; bias += GX_GPU_SOLID_VERTEX_BYTES) {
				const vao = backend.createVertexArray();
				this.vaos.push(vao);
				backend.bindVertexArray(vao);
				backend.bindArrayBuffer(this.vertexBuffer);
				backend.bindElementArrayBuffer(this.indexBuffer);
				gl.enableVertexAttribArray(0);
				gl.enableVertexAttribArray(1);
				if (format === GxGpuMaterial.Solid) {
					gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
					gl.vertexAttribPointer(1, 3, gl.UNSIGNED_BYTE, false, stride, 8);
				} else if (format <= GxGpuMaterial.Line) {
					const line = format === GxGpuMaterial.Line;
					gl.vertexAttribPointer(0, 2, gl.SHORT, false, stride, bias);
					gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, false, stride, bias + 4);
					gl.enableVertexAttribArray(2);
					gl.vertexAttribPointer(2, line ? 4 : 2, line ? gl.SHORT : gl.FLOAT, false, stride, bias + 8);
					gl.enableVertexAttribArray(3);
					gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_SHORT, stride, bias + 16);
				} else {
					gl.vertexAttribPointer(0, 4, gl.SHORT, false, stride, bias);
					gl.vertexAttribPointer(1, 3, gl.UNSIGNED_BYTE, false, stride, bias + 8);
					gl.enableVertexAttribArray(2);
					gl.vertexAttribIPointer(2, 4, gl.UNSIGNED_SHORT, stride, bias + 12);
					gl.enableVertexAttribArray(4);
					gl.enableVertexAttribArray(5);
					gl.vertexAttribIPointer(4, 4, gl.UNSIGNED_SHORT, stride, bias + 20);
					gl.vertexAttribIPointer(5, 4, gl.UNSIGNED_SHORT, stride, bias + 28);
					if (stride === GX_GPU_SHADED_TEXTURE_VERTEX_BYTES) {
						gl.enableVertexAttribArray(6);
						gl.enableVertexAttribArray(7);
						gl.vertexAttribIPointer(6, 4, gl.UNSIGNED_SHORT, stride, bias + 36);
						gl.vertexAttribIPointer(7, 2, gl.UNSIGNED_SHORT, stride, bias + 44);
					}
				}
			}
		}
		backend.bindVertexArray(null);
	}

	destroy(): void {
		const backend = this.targets.backend, gl = backend.gl;
		for (const vao of this.vaos) backend.deleteVertexArray(vao);
		backend.destroyBuffer(this.vertexBuffer);
		backend.destroyBuffer(this.indexBuffer);
		for (const program of this.programs) if (program) gl.deleteProgram(program.id);
		for (const shader of this.vertexShaders) gl.deleteShader(shader);
	}

	private select(state: GxGpuBatchState): GxGpuRasterProgram {
		const textured = state.material === GxGpuMaterial.Textured;
		const line = state.material === GxGpuMaterial.Line;
		const interlaced = state.skippedLineParity !== GX_GPU_SKIPPED_LINE_NONE;
		const half = state.renderMode === GxGpuRenderMode.ShaderBlend;
		const split = state.renderMode === GxGpuRenderMode.TwoPass;
		const quarter = state.blendMode === 3;
		const source = state.rasterSource;
		const output = half ? 4 : +split * 2 + +quarter;
		const key = (source * OUTPUTS + output) * FIELDS + +interlaced;
		const program = this.programs[key];
		if (program) return program;

		const backend = this.targets.backend;
		const format = state.planes ? state.planes + 2 : state.material;
		const id = backend.buildProgramWithVertexShader(this.vertexShaders[format], FRAGMENT_SHADER, `gx_gpu_raster_${key}`,
			this.defines + `#define GX_GPU_TEXTURED ${+textured}
#define GX_GPU_LINE ${+line}
#define GX_GPU_PLANES ${state.planes}
#define GX_GPU_TEXTURE_MODE ${state.textureMode}
#define GX_GPU_RAW_TEXTURE ${+state.rawTexture}
#define GX_GPU_DITHER ${+state.dither}
#define GX_GPU_INTERLACED ${+interlaced}
#define GX_GPU_SPLIT ${+split}
#define GX_GPU_QUARTER ${+quarter}
#define GX_GPU_SHADER_BLEND ${+half}
`);
		return this.programs[key] = new GxGpuRasterProgram(backend.gl, id);
	}

	upload(geometry: GxGpuGeometry): void {
		const backend = this.targets.backend, gl = backend.gl;
		backend.bindVertexArray(this.vaos[0]);
		backend.bindArrayBuffer(this.vertexBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, geometry.vertices, gl.STREAM_DRAW, 0, geometry.vertexBytes);
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.STREAM_DRAW, 0, geometry.indexCount);
	}

	readonly draw = (batch: GxGpuPrimitiveBatch, target: number, band: number, physical: GxGpuVramCopyRect, skip: number): void => {
		const targets = this.targets, backend = targets.backend, gl = backend.gl;
		const state = batch.state, bounds = targets.regions.entries[target].bounds;
		const textured = state.material === GxGpuMaterial.Textured;
		const program = this.select(state);
		targets.bindDraw(target, true);
		backend.setViewportRect(-GX_GPU_VERTEX_COORD_PERIOD - bounds.left, -GX_GPU_VERTEX_COORD_PERIOD - bounds.top - band,
			VIEWPORT, VIEWPORT);
		gl.scissor(physical.left - bounds.left, physical.top - bounds.top,
			physical.right - physical.left, physical.bottom - physical.top);
		program.bind(targets, state, bounds, band);
		if (textured || state.renderMode === GxGpuRenderMode.ShaderBlend) {
			backend.setActiveTexture(0);
			backend.bindTexture2D(targets.base);
		}
		const vao = VAO_BASE[state.planes ? state.planes + 2 : state.material];
		backend.bindVertexArray(this.vaos[vao + batch.vertexOffset / GX_GPU_SOLID_VERTEX_BYTES]);
		switch (state.renderMode) {
			case GxGpuRenderMode.Opaque:
				targets.bindOpaque(state.maskBitMode);
				break;
			case GxGpuRenderMode.ShaderBlend:
				backend.setBlendEnabled(false);
				break;
			case GxGpuRenderMode.TwoPass:
				targets.bindOpaque(state.maskBitMode);
				gl.uniform1i(program.blendClass, 0);
				gl.drawElements(gl.TRIANGLES, batch.indexCount, gl.UNSIGNED_SHORT, batch.firstIndex * 2);
				gl.uniform1i(program.blendClass, 1);
				targets.bindHardwareBlend(state);
				break;
			case GxGpuRenderMode.Hardware:
				targets.bindHardwareBlend(state);
				break;
		}
		gl.drawElements(gl.TRIANGLES, batch.indexCount - skip, gl.UNSIGNED_SHORT, (batch.firstIndex + skip) * 2);
	};
}
