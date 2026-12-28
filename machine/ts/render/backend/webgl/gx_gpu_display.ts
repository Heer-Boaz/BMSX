import type { GxGpuPcrtcScanout } from '../../../machine/devices/gx/gpu_pcrtc';
import { GX_GPU_DISPLAY_TARGET as DISPLAY, GX_GPU_DRAW_TARGET_COUNT as BASE } from '../gx_gpu_draw_targets';
import type { WebGLBackend } from './backend';
import { TEXTURE_UNIT_POST_PROCESSING_SOURCE } from './constants';
import type { WebGLGxGpuDrawTargets } from './gx_gpu_draw_targets';
import display from './shaders/gx_gpu_display.glsl';
import extract from './shaders/gx_gpu_extract.frag.glsl';
import words from './shaders/gx_gpu_words.glsl';

const DISPLAY_BINDING = 4;
const VIEW_BYTES = 2 * 16;
const DISPLAY_SOURCE = 'precision highp int;\n' + words + display;

// All readers of the retained image use the same source rectangle, including
// the unprocessed game image in screenshots and host overlay quads.
export function buildGxGpuDisplayProgram(backend: WebGLBackend, vertex: string, fragment: string, label: string, defines = ''): WebGLProgram {
	const gl = backend.gl;
	const program = backend.buildProgram(vertex, fragment.replace('#include "gx_gpu_display.glsl"', DISPLAY_SOURCE), label, defines);
	gl.uniformBlockBinding(program, gl.getUniformBlockIndex(program, 'GxGpuDisplay'), DISPLAY_BINDING);
	return program;
}

export class GxGpuDisplay {
	texture: WebGLTexture = null;
	private readonly views = [new Int32Array(VIEW_BYTES >> 2), new Int32Array(VIEW_BYTES >> 2)];
	private readonly slotBytes: number;
	private readonly viewBuffer: WebGLBuffer;
	private readonly extractProgram: WebGLProgram;
	private readonly extractSource: WebGLUniformLocation;

	constructor(private readonly targets: WebGLGxGpuDrawTargets, vertex: WebGLShader) {
		const backend = targets.backend, gl = backend.gl;
		// Slot zero stays zero-initialized for composed or LUT output. Each
		// field caches its own native view so alternating fields need no uploads.
		this.slotBytes = backend.uniformBufferStride(VIEW_BYTES);
		this.viewBuffer = backend.createUniformBuffer(2 * this.slotBytes + VIEW_BYTES, 'dynamic');
		backend.bindUniformBufferRange(DISPLAY_BINDING, this.viewBuffer, 0, VIEW_BYTES);
		this.extractProgram = backend.buildProgramWithVertexShader(vertex, extract, 'gx_gpu_extract');
		backend.useProgram(this.extractProgram);
		gl.uniform1i(gl.getUniformLocation(this.extractProgram, 'u_texture'), TEXTURE_UNIT_POST_PROCESSING_SOURCE);
		this.extractSource = gl.getUniformLocation(this.extractProgram, 'u_source');
	}

	destroy(): void {
		const backend = this.targets.backend;
		backend.gl.deleteProgram(this.extractProgram);
		backend.destroyBuffer(this.viewBuffer);
	}

	release(): void {
		this.targets.regions.pinnedDisplay = -1;
		if (!this.texture) return;
		this.texture = null;
		this.targets.backend.bindUniformBufferRange(DISPLAY_BINDING, this.viewBuffer, 0, VIEW_BYTES);
	}

	// A pinned VFB can supply either field directly. The base can only
	// lend its pixels until the next GX command: a LUT consumes it now,
	// otherwise retain just the visible rows in the spare.
	select(scanout: GxGpuPcrtcScanout, quantize: boolean): WebGLTexture | null {
		const targets = this.targets, regions = targets.regions;
		const target = regions.findDisplay(scanout);
		if (target < 0) return null;
		const circuit = scanout.circuits[0];
		const width = scanout.outputWidth, height = scanout.outputHeight;
		let x = regions.displayX, y = regions.displayY, stride = circuit.linearFieldSourceRowStep;
		if (target !== BASE || quantize) {
			if (!quantize) regions.pinnedDisplay = target;
			this.texture = targets.colors[target];
		} else {
			const rows = circuit.fieldDisplayLineCount;
			if (stride === 1) {
				targets.begin();
				regions.prepareDisplay(width, rows, true);
				targets.end();
			} else {
				const backend = targets.backend;
				regions.prepareDisplay(width, rows, false);
				backend.useProgram(this.extractProgram);
				backend.gl.uniform2i(this.extractSource, x, y);
				backend.drawFullscreen(targets.base, targets.displayFramebuffer, width, rows);
				stride = 1;
			}
			this.texture = targets.colors[DISPLAY];
			x = y = 0;
		}
		const slot = scanout.interlaced ? scanout.field : 0;
		const view = this.views[slot], field = scanout.interlaced ? slot : -1;
		const offset = (slot + 1) * this.slotBytes;
		if (view[0] !== x || view[1] !== y || view[2] !== width || view[3] !== height
			|| view[4] !== field || view[5] !== stride) {
			view[0] = x;
			view[1] = y;
			view[2] = width;
			view[3] = height;
			view[4] = field;
			view[5] = stride;
			targets.backend.updateUniformBuffer(this.viewBuffer, view, offset);
		}
		targets.backend.bindUniformBufferRange(DISPLAY_BINDING, this.viewBuffer, offset, VIEW_BYTES);
		return this.texture;
	}
}
