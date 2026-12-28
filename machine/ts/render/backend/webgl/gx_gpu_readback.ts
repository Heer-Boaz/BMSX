import { GX_GPU_VRAM_X_ADDRESS_PERIOD, gxGpuVramYAddressMask } from 'bmsx-spec/gx/vram';
import type { GxGpuReadbackPortView } from '../../../machine/devices/gx/gpu_command_buffer';
import { GxGpuVramCopyRect, GxGpuVramReadLayout } from '../gx_gpu_vram_rect';
import { RGBA8_LINEAR_TEXTURE_PARAMS } from '../texture_params';
import { glSetTexture2DParams } from './gl_resources';
import { GxGpuVramReadProgram, type WebGLGxGpuDrawTargets } from './gx_gpu_draw_targets';
import fragment from './shaders/gx_gpu_readback.frag.glsl';

export class GxGpuReadback {
	vramBytes: Uint8Array;
	private readonly layout = new GxGpuVramReadLayout();
	private readonly damage = new GxGpuVramCopyRect();
	private readonly program: GxGpuVramReadProgram;
	private readonly params: WebGLUniformLocation;
	private readonly texture: WebGLTexture;
	private readonly framebuffer: WebGLFramebuffer;
	private readonly checkpoints: WebGLTexture[] = [];
	private checkpointFramebuffer: WebGLFramebuffer = null;

	constructor(private readonly targets: WebGLGxGpuDrawTargets, vertex: WebGLShader) {
		const backend = targets.backend, gl = backend.gl;
		this.program = new GxGpuVramReadProgram(backend, vertex, fragment, 'gx_gpu_readback', '');
		this.params = gl.getUniformLocation(this.program.id, 'u_readback');
		this.texture = backend.createTexture(null, GX_GPU_VRAM_X_ADDRESS_PERIOD >> 1, backend.gxGpuVramTextureRows, RGBA8_LINEAR_TEXTURE_PARAMS);
		this.framebuffer = backend.createRenderTarget(this.texture);
	}

	destroy(): void {
		const backend = this.targets.backend;
		this.releaseCheckpoints();
		backend.gl.deleteFramebuffer(this.framebuffer);
		backend.destroyTexture(this.texture);
		backend.gl.deleteProgram(this.program.id);
	}

	private read(x: number, y: number, width: number, height: number, yMask: number): void {
		const layout = this.layout;
		layout.set(x, y, width, height, yMask);
		const targets = this.targets, backend = targets.backend, gl = backend.gl;
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
		backend.setViewportRect(0, 0, layout.pairs, height);
		gl.disable(gl.SCISSOR_TEST);
		backend.setDepthTestEnabled(false);
		backend.setDepthMask(false);
		backend.setCullEnabled(false);
		backend.setBlendEnabled(false);
		this.program.bind(targets);
		gl.uniform4i(this.params, layout.left, layout.top, GX_GPU_VRAM_X_ADDRESS_PERIOD - 1, yMask);
		targets.bindReadTextures();
		backend.bindVertexArray(null);
		gl.drawArrays(gl.TRIANGLES, 0, 3);

		// One pack draw. At the physical seams, direct the wrapped portions
		// to their own offsets in the same machine-owned VRAM.
		gl.pixelStorei(gl.PACK_ROW_LENGTH, GX_GPU_VRAM_X_ADDRESS_PERIOD >> 1);
		for (let source = 0; source < height;) {
			const row = (layout.top + source) & yMask;
			const rows = Math.min(height - source, yMask + 1 - row);
			const offset = row * GX_GPU_VRAM_X_ADDRESS_PERIOD;
			gl.readPixels(0, source, layout.firstPairs, rows, gl.RGBA, gl.UNSIGNED_BYTE, this.vramBytes, (offset + layout.left) * 2);
			if (layout.firstPairs < layout.pairs) {
				gl.readPixels(layout.firstPairs, source, layout.pairs - layout.firstPairs, rows, gl.RGBA, gl.UNSIGNED_BYTE, this.vramBytes, offset * 2);
			}
			source += rows;
		}
		gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
	}

	complete(port: GxGpuReadbackPortView, commandLimit: number): void {
		if (!port.claimReadback(commandLimit)) return;
		const mask = gxGpuVramYAddressMask(port.vramYAddressExtensionWord) & this.targets.backend.gxGpuVramTextureRowMask;
		this.read(port.x, port.y, port.readWidth, port.height, mask);
		port.completeReadback(port.token);
	}

	captureSnapshot(): void {
		const dirty = this.targets.regions.takeSnapshotDamage(this.damage);
		if (dirty.left >= dirty.right || dirty.top >= dirty.bottom) return;
		this.read(dirty.left, dirty.top, dirty.right - dirty.left, dirty.bottom - dirty.top, this.targets.backend.gxGpuVramTextureRowMask);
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
		backend.gl.deleteFramebuffer(this.checkpointFramebuffer);
		this.checkpointFramebuffer = null;
	}
}
