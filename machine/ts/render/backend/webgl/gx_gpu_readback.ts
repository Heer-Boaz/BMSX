import { GX_GPU_VRAM_X_ADDRESS_PERIOD, gxGpuVramYAddressMask } from 'bmsx-spec/gx/vram';
import type { GxGpuReadbackPortView } from '../../../machine/devices/gx/gpu_command_buffer';
import { GxGpuVramCopyRect } from '../gx_gpu_vram_rect';
import { RGBA8_LINEAR_TEXTURE_PARAMS } from '../texture_params';
import { glSetTexture2DParams } from './gl_resources';
import { GxGpuVramReadProgram, type WebGLGxGpuDrawTargets } from './gx_gpu_draw_targets';
import fragment from './shaders/gx_gpu_readback.frag.glsl';

export class GxGpuReadback {
	readonly snapshot: Uint8Array;
	readonly snapshotWords: Uint16Array;
	private readonly damage = new GxGpuVramCopyRect();
	private readonly program: GxGpuVramReadProgram;
	private readonly params: WebGLUniformLocation;
	private readonly texture: WebGLTexture;
	private readonly framebuffer: WebGLFramebuffer;
	private readonly checkpoints: WebGLTexture[] = [];
	private checkpointFramebuffer: WebGLFramebuffer = null;

	constructor(private readonly targets: WebGLGxGpuDrawTargets, vertex: WebGLShader) {
		const backend = targets.backend, gl = backend.gl;
		this.snapshotWords = new Uint16Array(GX_GPU_VRAM_X_ADDRESS_PERIOD * backend.gxGpuVramTextureRows);
		this.snapshot = new Uint8Array(this.snapshotWords.buffer);
		this.program = new GxGpuVramReadProgram(backend, vertex, fragment, 'gx_gpu_readback', '');
		this.params = gl.getUniformLocation(this.program.id, 'u_readback');
		this.texture = backend.createColorTexture({ width: GX_GPU_VRAM_X_ADDRESS_PERIOD >> 1, height: backend.gxGpuVramTextureRows });
		this.framebuffer = backend.createRenderTarget(this.texture) as WebGLFramebuffer;
	}

	destroy(): void {
		const backend = this.targets.backend;
		this.releaseCheckpoints();
		backend.destroyRenderTarget(this.framebuffer);
		backend.destroyTexture(this.texture);
		backend.gl.deleteProgram(this.program.id);
	}

	private pack(x: number, y: number, packedWidth: number, height: number, yMask: number): void {
		const targets = this.targets, backend = targets.backend, gl = backend.gl;
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
		backend.setViewportRect(0, 0, packedWidth, height);
		gl.disable(gl.SCISSOR_TEST);
		backend.setDepthTestEnabled(false);
		backend.setDepthMask(false);
		backend.setCullEnabled(false);
		backend.setBlendEnabled(false);
		this.program.bind(targets);
		gl.uniform4i(this.params, x, y, GX_GPU_VRAM_X_ADDRESS_PERIOD - 1, yMask);
		targets.bindReadTextures();
		backend.bindVertexArray(null);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	complete(port: GxGpuReadbackPortView, commandLimit: number): void {
		if (!port.claimReadback(commandLimit)) return;
		const backend = this.targets.backend, gl = backend.gl;
		const token = port.token, width = port.width, height = port.height;
		const packedWidth = (width + 1) >> 1;
		this.pack(port.x, port.y, packedWidth, height, gxGpuVramYAddressMask(port.vramYAddressExtensionWord) & backend.gxGpuVramTextureRowMask);
		gl.readPixels(0, 0, packedWidth, height, gl.RGBA, gl.UNSIGNED_BYTE, port.pixelBytes);
		// Each row is packed independently, including a final pair for odd
		// widths. Compact only those padded rows, directly in the port.
		if (width & 1) {
			const bytes = width * 2;
			for (let row = 1; row < height; ++row) {
				const source = row * (bytes + 2);
				port.pixelBytes.copyWithin(row * bytes, source, source + bytes);
			}
		}
		port.completeReadback(token);
	}

	captureSnapshot(): void {
		const dirty = this.targets.regions.takeSnapshotDamage(this.damage);
		if (dirty.left >= dirty.right || dirty.top >= dirty.bottom) return;
		const backend = this.targets.backend, gl = backend.gl;
		// Align to word pairs so PACK_ROW_LENGTH can DMA straight into the
		// persistent snapshot, including sub-rectangles of installed VRAM.
		const left = dirty.left & ~1, right = (dirty.right + 1) & ~1;
		const packedWidth = (right - left) >> 1, height = dirty.bottom - dirty.top;
		this.pack(left, dirty.top, packedWidth, height, backend.gxGpuVramTextureRowMask);
		gl.pixelStorei(gl.PACK_ROW_LENGTH, GX_GPU_VRAM_X_ADDRESS_PERIOD >> 1);
		gl.readPixels(0, 0, packedWidth, height, gl.RGBA, gl.UNSIGNED_BYTE, this.snapshot,
			(dirty.top * GX_GPU_VRAM_X_ADDRESS_PERIOD + left) * 2);
		gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
	}

	captureCheckpoint(slot: number): void {
		const targets = this.targets, backend = targets.backend, gl = backend.gl;
		targets.begin();
		targets.regions.resolveAll();
		targets.end();
		backend.setActiveTexture(0);
		let texture = this.checkpoints[slot];
		if (texture === undefined) {
			texture = gl.createTexture();
			backend.bindTexture2D(texture);
			gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB5_A1, GX_GPU_VRAM_X_ADDRESS_PERIOD, backend.gxGpuVramTextureRows);
			glSetTexture2DParams(gl, RGBA8_LINEAR_TEXTURE_PARAMS);
			this.checkpoints[slot] = texture;
		} else {
			backend.bindTexture2D(texture);
		}
		gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.baseFramebuffer);
		gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, backend.gxGpuVramTextureRows);
	}

	restoreCheckpoint(slot: number): void {
		const targets = this.targets, backend = targets.backend, gl = backend.gl;
		targets.regions.replace(false);
		if (!this.checkpointFramebuffer) this.checkpointFramebuffer = gl.createFramebuffer();
		gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.checkpointFramebuffer);
		gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.checkpoints[slot], 0);
		backend.setActiveTexture(0);
		backend.bindTexture2D(targets.base);
		gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, backend.gxGpuVramTextureRows);
		gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
	}

	releaseCheckpoints(): void {
		const backend = this.targets.backend;
		for (const texture of this.checkpoints) if (texture) backend.destroyTexture(texture);
		this.checkpoints.length = 0;
		backend.destroyRenderTarget(this.checkpointFramebuffer);
		this.checkpointFramebuffer = null;
	}
}
