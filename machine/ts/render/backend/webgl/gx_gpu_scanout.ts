import {
	GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA, GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB,
	GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA, GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB,
	GX_GPU_PCRTC_SCANOUT_DRAW_NONE, GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA,
	type GxGpuPcrtcScanout,
} from '../../../machine/devices/gx/gpu_pcrtc';
import { GX_GPU_SCANOUT_CIRCUIT_BYTES as CIRCUIT_BYTES, GxGpuScanoutRect, writeGxGpuScanoutCircuit } from '../gx_gpu_scanout';
import { GxGpuVramReadProgram, type WebGLGxGpuDrawTargets } from './gx_gpu_draw_targets';
import fragment from './shaders/gx_gpu_scanout.frag.glsl';

const CIRCUIT_BINDING = 3;

export class GxGpuScanout {
	private readonly programs: GxGpuVramReadProgram[] = [];
	private readonly slotBytes: number;
	private readonly circuitBuffer: WebGLBuffer;
	private readonly upload: Uint32Array;
	private readonly circuits: Uint32Array[];
	private readonly rects = [new GxGpuScanoutRect(), new GxGpuScanoutRect()];
	private revision = -1;
	private field = -1;

	constructor(private readonly targets: WebGLGxGpuDrawTargets, vertex: WebGLShader, defines: string) {
		const backend = targets.backend, gl = backend.gl;
		const alignment = gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) as number;
		this.slotBytes = CIRCUIT_BYTES + (alignment - CIRCUIT_BYTES % alignment) % alignment;
		const stride = this.slotBytes >> 2;
		this.upload = new Uint32Array(stride + (CIRCUIT_BYTES >> 2));
		this.circuits = [this.upload.subarray(0, CIRCUIT_BYTES >> 2), this.upload.subarray(stride)];
		this.circuitBuffer = backend.createUniformBuffer(this.upload.byteLength, 'dynamic');
		for (let i = 0; i < 4; ++i) {
			this.programs.push(new GxGpuVramReadProgram(backend, vertex, fragment, `gx_gpu_scanout_${i}`,
				defines + `#define GX_GPU_SCANOUT_LINEAR ${i & 1}\n#define GX_GPU_INTERLACED_FIELD ${i >> 1}\n`));
			const id = this.programs[i].id;
			gl.uniformBlockBinding(id, gl.getUniformBlockIndex(id, 'GxGpuScanoutCircuit'), CIRCUIT_BINDING);
		}
	}

	destroy(): void {
		const backend = this.targets.backend;
		for (const program of this.programs) backend.gl.deleteProgram(program.id);
		backend.destroyBuffer(this.circuitBuffer);
	}

	private drawCircuit(scanout: GxGpuPcrtcScanout, index: number, path: number): void {
		// The presentation surface is opaque. PMODE source alpha still
		// controls RGB composition, but alpha-only output has no consumer.
		if (path === GX_GPU_PCRTC_SCANOUT_DRAW_NONE || path === GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA) return;
		const targets = this.targets, backend = targets.backend, gl = backend.gl;
		const circuit = scanout.circuits[index];
		this.programs[(scanout.interlaced ? 2 : 0) + +circuit.linearSampling].bind(targets);
		backend.bindUniformBufferRange(CIRCUIT_BINDING, this.circuitBuffer, index * this.slotBytes, CIRCUIT_BYTES);
		const rect = this.rects[index];
		gl.scissor(rect.left, scanout.outputHeight - rect.top - rect.height, rect.width, rect.height);
		if (path === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB || path === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA) {
			backend.setBlendEnabled(true);
			backend.setBlendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
		} else if (path === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB || path === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA) {
			backend.setBlendEnabled(true);
			backend.setBlendColor(0, 0, 0, scanout.blendAlpha / 255);
			backend.setBlendFuncSeparate(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA, gl.ONE, gl.ZERO);
		} else {
			backend.setBlendEnabled(false);
		}
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	draw(framebuffer: WebGLFramebuffer, width: number, height: number, scanout: GxGpuPcrtcScanout): void {
		const targets = this.targets, backend = targets.backend, gl = backend.gl;
		const field = scanout.interlaced ? scanout.field : -1;
		if (this.revision !== scanout.revision || this.field !== field) {
			for (let i = 0; i < this.circuits.length; ++i) {
				const circuit = scanout.circuits[i];
				this.rects[i].set(scanout, circuit);
				writeGxGpuScanoutCircuit(this.circuits[i], scanout, circuit,
					i === 0 ? scanout.circuit1OutputPath : scanout.circuit2OutputPath);
			}
			backend.updateUniformBuffer(this.circuitBuffer, this.upload);
			this.revision = scanout.revision;
			this.field = field;
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
		backend.setViewportRect(0, 0, width, height);
		backend.setDepthTestEnabled(false);
		backend.setDepthMask(false);
		backend.setCullEnabled(false);
		backend.bindVertexArray(null);
		gl.enable(gl.SCISSOR_TEST);
		if (scanout.backgroundRequired !== 0) {
			const rgb = scanout.backgroundColor;
			gl.clearColor((rgb & 255) / 255, ((rgb >> 8) & 255) / 255, ((rgb >> 16) & 255) / 255, 1);
			gl.scissor(0, 0, width, height);
			gl.clear(gl.COLOR_BUFFER_BIT);
		}
		targets.bindReadTextures();
		this.drawCircuit(scanout, 1, scanout.circuit2OutputPath);
		this.drawCircuit(scanout, 0, scanout.circuit1OutputPath);
		gl.disable(gl.SCISSOR_TEST);
		backend.setBlendEnabled(false);
	}
}
