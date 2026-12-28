import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import { GX_GPU_DISPLAY_TARGET as DISPLAY, GX_GPU_DRAW_TARGET_COUNT as BASE, GxGpuDrawTargets } from '../gx_gpu_draw_targets';
import { GxGpuMaterial, GxGpuRenderMode, type GxGpuBatchState } from '../gx_gpu_geometry';
import { gxGpuMaskBitCheckBeforeDraw } from '../gx_gpu_render_rules';
import type { GxGpuVramCopyRect } from '../gx_gpu_vram_rect';
import { RGBA8_LINEAR_TEXTURE_PARAMS } from '../texture_params';
import type { WebGLBackend } from './backend';
import { glSetTexture2DParams } from './gl_resources';
import vramRead from './shaders/gx_gpu_vram_read.glsl';
import words from './shaders/gx_gpu_words.glsl';

// History textures share one attachment; they never own live VRAM.
const HISTORY = DISPLAY + 1;

export class WebGLGxGpuDrawTargets {
	readonly regions: GxGpuDrawTargets;
	readonly colors: WebGLTexture[] = [];
	private readonly framebuffers: WebGLFramebuffer[] = [];
	private readonly checkpoints: WebGLTexture[] = [];
	private readTarget = -1;
	private drawTarget = -1;
	private scissor = false;

	constructor(readonly backend: WebGLBackend) {
		const gl = backend.gl;
		backend.setActiveTexture(0);
		for (let i = 0; i <= DISPLAY; ++i) {
			const texture = gl.createTexture();
			backend.bindTexture2D(texture);
			glSetTexture2DParams(gl, RGBA8_LINEAR_TEXTURE_PARAMS);
			this.colors.push(texture);
			this.framebuffers.push(backend.createRenderTarget(texture));
			if (i === BASE) gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB5_A1, GX_GPU_VRAM_X_ADDRESS_PERIOD, backend.gxGpuVramTextureRows);
		}
		this.regions = new GxGpuDrawTargets(backend.gxGpuVramTextureRows,
			this.allocate.bind(this), this.copy.bind(this), this.clear.bind(this), this.swapDisplay.bind(this));
	}

	destroy(): void {
		this.releaseCheckpoints();
		for (const framebuffer of this.framebuffers) this.backend.gl.deleteFramebuffer(framebuffer);
		for (const texture of this.colors) this.backend.destroyTexture(texture);
	}

	get base(): WebGLTexture { return this.colors[BASE]; }
	get displayFramebuffer(): WebGLFramebuffer { return this.framebuffers[DISPLAY]; }

	private swapDisplay(target: number): void {
		// The presentation chain still holds this texture, including on hidden commits.
		const color = this.colors[target], framebuffer = this.framebuffers[target];
		this.colors[target] = this.colors[DISPLAY];
		this.framebuffers[target] = this.framebuffers[DISPLAY];
		this.colors[DISPLAY] = color;
		this.framebuffers[DISPLAY] = framebuffer;
		this.readTarget = this.drawTarget = -1;
	}

	private allocate(target: number, width: number, height: number): void {
		const backend = this.backend, gl = backend.gl;
		backend.setActiveTexture(0);
		backend.bindTexture2D(this.colors[target]);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB5_A1, width, height, 0, gl.RGBA, gl.UNSIGNED_SHORT_5_5_5_1, null);
	}

	// Only the GX command interval owns these bindings. A GPUREAD, display
	// pass or history operation can change either framebuffer between intervals.
	begin(): void {
		const backend = this.backend, gl = backend.gl;
		this.readTarget = this.drawTarget = -1;
		this.scissor = false;
		gl.disable(gl.SCISSOR_TEST);
		backend.setDepthTestEnabled(false);
		backend.setDepthMask(false);
		backend.setCullEnabled(false);
	}

	end(): void {
		const gl = this.backend.gl;
		if (this.scissor) gl.disable(gl.SCISSOR_TEST);
		this.backend.setBlendEquationSeparate(gl.FUNC_ADD, gl.FUNC_ADD);
	}

	bindDraw(target: number, scissor: boolean): void {
		const gl = this.backend.gl;
		if (this.drawTarget !== target) {
			gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.framebuffers[target]);
			this.drawTarget = target;
		}
		if (this.scissor !== scissor) {
			if (scissor) gl.enable(gl.SCISSOR_TEST);
			else gl.disable(gl.SCISSOR_TEST);
			this.scissor = scissor;
		}
	}

	private clear(target: number, word: number): void {
		const gl = this.backend.gl;
		this.bindDraw(target, false);
		gl.clearColor(((word >>> 3) & 31) / 31, ((word >>> 11) & 31) / 31, ((word >>> 19) & 31) / 31, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
	}

	private bindRead(source: number): void {
		if (this.readTarget === source) return;
		const gl = this.backend.gl;
		gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.framebuffers[source]);
		this.readTarget = source;
	}

	private copy(source: number, target: number, sx: number, sy: number, x: number, y: number, width: number, height: number): void {
		const gl = this.backend.gl;
		this.bindDraw(target, false);
		this.bindRead(source);
		gl.blitFramebuffer(sx, sy, sx + width, sy + height, x, y, x + width, y + height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
	}

	private readonly copyCheckpointBase = (b: GxGpuVramCopyRect): void => {
		this.copy(BASE, HISTORY, b.left, b.top, b.left, b.top, b.right - b.left, b.bottom - b.top);
	};

	private readonly copyCheckpointRegion = (left: number, top: number, right: number, bottom: number): void => {
		this.regions.visitBase(left, top, right, bottom, this.copyCheckpointBase);
		const entries = this.regions.entries;
		for (let i = 0; i < entries.length; ++i) {
			const entry = entries[i];
			if (!entry.valid) continue;
			const b = entry.bounds;
			const x = Math.max(left, b.left), y = Math.max(top, b.top);
			const width = Math.min(right, b.right) - x, height = Math.min(bottom, b.bottom) - y;
			if (width > 0 && height > 0) this.copy(i, HISTORY, x - b.left, y - b.top, x, y, width, height);
		}
	};

	captureCheckpoint(slot: number): void {
		const damage = this.regions.takeCheckpointDamage(slot);
		if (damage.empty()) return;
		const backend = this.backend, gl = backend.gl;
		let texture = this.checkpoints[slot];
		if (!texture) {
			texture = this.checkpoints[slot] = gl.createTexture();
			backend.setActiveTexture(0);
			backend.bindTexture2D(texture);
			gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB5_A1, GX_GPU_VRAM_X_ADDRESS_PERIOD, backend.gxGpuVramTextureRows);
			this.framebuffers[HISTORY] ??= gl.createFramebuffer();
		}
		this.begin();
		this.bindDraw(HISTORY, false);
		gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
		damage.consume(null, this.copyCheckpointRegion);
	}

	restoreCheckpoint(slot: number): void {
		const gl = this.backend.gl;
		this.regions.replace(slot);
		this.begin();
		this.bindRead(HISTORY);
		gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.checkpoints[slot], 0);
		this.copy(HISTORY, BASE, 0, 0, 0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, this.backend.gxGpuVramTextureRows);
	}

	releaseCheckpoints(): void {
		if (this.framebuffers[HISTORY]) this.backend.gl.deleteFramebuffer(this.framebuffers.pop());
		for (const texture of this.checkpoints) this.backend.destroyTexture(texture);
		this.checkpoints.length = this.regions.checkpointDamage.length = 0;
	}

	bindOpaque(maskBitMode: number): void {
		const backend = this.backend, gl = backend.gl;
		if (!gxGpuMaskBitCheckBeforeDraw(maskBitMode)) {
			backend.setBlendEnabled(false);
			return;
		}
		// DST_ALPHA is the protection bit, so a protected word keeps all
		// four channels. This works for transfers as well as primitives.
		backend.setBlendEnabled(true);
		backend.setBlendEquationSeparate(gl.FUNC_ADD, gl.FUNC_ADD);
		backend.setBlendFuncSeparate(gl.ONE_MINUS_DST_ALPHA, gl.DST_ALPHA, gl.ONE_MINUS_DST_ALPHA, gl.DST_ALPHA);
	}

	bindHardwareBlend(state: GxGpuBatchState): void {
		const backend = this.backend, gl = backend.gl;
		backend.setBlendEnabled(true);
		backend.setBlendEquationSeparate(state.blendMode === 2 ? gl.FUNC_REVERSE_SUBTRACT : gl.FUNC_ADD, gl.FUNC_ADD);
		if (gxGpuMaskBitCheckBeforeDraw(state.maskBitMode)) {
			backend.setBlendFuncSeparate(gl.ONE_MINUS_DST_ALPHA, gl.ONE, gl.ONE_MINUS_DST_ALPHA, gl.DST_ALPHA);
		} else {
			const mixed = state.renderMode === GxGpuRenderMode.Hardware && state.material === GxGpuMaterial.Textured;
			backend.setBlendFuncSeparate(gl.ONE, mixed ? gl.SRC_ALPHA : gl.ONE, gl.ONE, gl.ZERO);
		}
	}

	bindReadTextures(): void {
		const backend = this.backend;
		backend.setActiveTexture(0);
		backend.bindTexture2D(this.base);
		for (let i = 0; i < BASE; ++i) {
			backend.setActiveTexture(i + 1);
			// A sampler needs a complete texture even for an empty rectangle.
			backend.bindTexture2D(this.regions.entries[i].valid ? this.colors[i] : this.base);
		}
	}
}

// GPUREAD and scanout see the current VFB contents directly, without
// resolving render targets or introducing a second full-size VRAM copy.
export class GxGpuVramReadProgram {
	readonly id: WebGLProgram;
	private readonly rectangles: WebGLUniformLocation[];
	private revision = -1;

	constructor(backend: WebGLBackend, vertex: WebGLShader, source: string, label: string, defines: string) {
		const gl = backend.gl;
		this.id = backend.buildProgramWithVertexShader(vertex,
			source.replace('#include "gx_gpu_words.glsl"', words).replace('#include "gx_gpu_vram_read.glsl"', vramRead),
			label, defines);
		backend.useProgram(this.id);
		gl.uniform1i(gl.getUniformLocation(this.id, 'u_cached0'), 1);
		gl.uniform1i(gl.getUniformLocation(this.id, 'u_cached1'), 2);
		this.rectangles = [gl.getUniformLocation(this.id, 'u_cachedRect0'), gl.getUniformLocation(this.id, 'u_cachedRect1')];
	}

	bind(targets: WebGLGxGpuDrawTargets): void {
		const backend = targets.backend, regions = targets.regions;
		backend.useProgram(this.id);
		if (this.revision === regions.revision) return;
		for (let i = 0; i < BASE; ++i) {
			const entry = regions.entries[i], rect = entry.bounds;
			if (entry.valid) backend.gl.uniform4i(this.rectangles[i], rect.left, rect.top, rect.right, rect.bottom);
			else backend.gl.uniform4i(this.rectangles[i], 0, 0, 0, 0);
		}
		this.revision = regions.revision;
	}
}
