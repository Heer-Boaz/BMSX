import { GX_GPU_SKIPPED_LINE_NONE } from '../../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_SOLID_VERTEX_BYTES, GX_GPU_WIDE_VERTEX_BYTES, GxGpuMaterial, GxGpuRenderMode,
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
const SOURCES = 4 + 3 * 3; // solid/line ± dither, then normal/dithered/raw per texture depth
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
	private readonly programs = new Array<GxGpuRasterProgram>(SOURCES * OUTPUTS * FIELDS);
	private readonly vertexBuffer: WebGLBuffer;
	private readonly indexBuffer: WebGLBuffer;
	private readonly vaos: WebGLVertexArrayObject[];

	constructor(private readonly targets: WebGLGxGpuDrawTargets, private readonly defines: string) {
		const backend = targets.backend, gl = backend.gl;
		this.vertexShaders = [GxGpuMaterial.Solid, GxGpuMaterial.Textured, GxGpuMaterial.Line].map(material =>
			backend.compileShader(gl.VERTEX_SHADER, vertex, 'gx_gpu_raster', 'vs',
				`#define GX_GPU_RASTER_VIEWPORT_EXTENT ${VIEWPORT}
#define GX_GPU_TEXTURED ${+(material === GxGpuMaterial.Textured)}
#define GX_GPU_LINE ${+(material === GxGpuMaterial.Line)}
`));
		this.vertexBuffer = gl.createBuffer();
		this.indexBuffer = gl.createBuffer();
		// WebGL2 lacks base-vertex draws. Global indices leave exactly two
		// possible byte remainders for a wide run in the mixed stream.
		this.vaos = [backend.createVertexArray(), backend.createVertexArray(), backend.createVertexArray()];
		for (let i = 0; i < this.vaos.length; ++i) {
			backend.bindVertexArray(this.vaos[i]);
			backend.bindArrayBuffer(this.vertexBuffer);
			backend.bindElementArrayBuffer(this.indexBuffer);
			gl.enableVertexAttribArray(0);
			gl.enableVertexAttribArray(1);
			if (i === 0) {
				gl.vertexAttribPointer(0, 2, gl.FLOAT, false, GX_GPU_SOLID_VERTEX_BYTES, 0);
				gl.vertexAttribPointer(1, 3, gl.UNSIGNED_BYTE, false, GX_GPU_SOLID_VERTEX_BYTES, 8);
			} else {
				const bias = (i - 1) * GX_GPU_SOLID_VERTEX_BYTES;
				gl.vertexAttribPointer(0, 2, gl.SHORT, false, GX_GPU_WIDE_VERTEX_BYTES, bias);
				gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, false, GX_GPU_WIDE_VERTEX_BYTES, bias + 4);
				gl.enableVertexAttribArray(2);
				gl.vertexAttribPointer(2, 4, gl.SHORT, false, GX_GPU_WIDE_VERTEX_BYTES, bias + 8);
				gl.enableVertexAttribArray(3);
				gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_SHORT, GX_GPU_WIDE_VERTEX_BYTES, bias + 16);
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
		const source = textured ? 4 + state.textureMode * 3 + (state.rawTexture ? 2 : +state.dither) : +line * 2 + +state.dither;
		const output = half ? 4 : +split * 2 + +quarter;
		const key = (source * OUTPUTS + output) * FIELDS + +interlaced;
		const program = this.programs[key];
		if (program) return program;

		const backend = this.targets.backend;
		const id = backend.buildProgramWithVertexShader(this.vertexShaders[state.material], FRAGMENT_SHADER, `gx_gpu_raster_${key}`,
			this.defines + `#define GX_GPU_TEXTURED ${+textured}
#define GX_GPU_LINE ${+line}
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
		backend.accountUpload('vertex', geometry.vertexBytes);
		backend.accountUpload('index', geometry.indexCount * 2);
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
		backend.bindVertexArray(this.vaos[state.material === GxGpuMaterial.Solid ? 0 : 1 + batch.vertexOffset / GX_GPU_SOLID_VERTEX_BYTES]);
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
