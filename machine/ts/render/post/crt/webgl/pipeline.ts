import { crtNoiseTextureBytes, CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT } from '../noise';
import { RGBA8_LINEAR_TEXTURE_PARAMS, TEXTURE_WRAP_REPEAT } from '../../../backend/texture_params';
import type { CRTPipelineState } from '../../../presentation_chain';
import type { WebGLBackend } from '../../../backend/webgl/backend';
import { buildGxGpuDisplayProgram } from '../../../backend/webgl/gx_gpu_display';
import type { VideoPresenter } from '../../../video_presenter';
import { TEXTURE_UNIT_POST_PROCESSING_SOURCE, TEXTURE_UNIT_CRT_NOISE } from '../../../backend/webgl/constants';
import crtFragment from './shaders/crt.frag.glsl';
import presentFragment from './shaders/present.frag.glsl';
import crtVertex from './shaders/crt.vert.glsl';
import fullscreenVertex from '../../webgl/shaders/fullscreen.vert.glsl';

export class WebGLDisplay {
	private readonly present: WebGLProgram;
	private readonly crt: WebGLProgram;
	private readonly resolution: WebGLUniformLocation;
	private readonly srcTexel: WebGLUniformLocation;
	private readonly noiseOffset: WebGLUniformLocation;
	private readonly enableNoise: WebGLUniformLocation;
	private readonly enableColorBleed: WebGLUniformLocation;
	private readonly enableScanlines: WebGLUniformLocation;
	private readonly enableBlur: WebGLUniformLocation;
	private readonly enableGlow: WebGLUniformLocation;
	private readonly enableFringing: WebGLUniformLocation;
	private readonly enableAperture: WebGLUniformLocation;
	private readonly noiseIntensity: WebGLUniformLocation;
	private readonly colorBleed: WebGLUniformLocation;
	private readonly blurIntensity: WebGLUniformLocation;
	private readonly glowColor: WebGLUniformLocation;
	private noise: WebGLTexture;
	private sourceWidth = 0;

	constructor(private readonly backend: WebGLBackend, private readonly presenter: VideoPresenter) {
		const gl = backend.gl;
		this.present = buildGxGpuDisplayProgram(backend, fullscreenVertex, presentFragment, 'Present');
		backend.useProgram(this.present);
		gl.uniform1i(gl.getUniformLocation(this.present, 'u_texture'), TEXTURE_UNIT_POST_PROCESSING_SOURCE);
		const crt = this.crt = buildGxGpuDisplayProgram(backend, crtVertex, crtFragment, 'CRT');
		backend.useProgram(crt);
		gl.uniform1i(gl.getUniformLocation(crt, 'u_texture'), TEXTURE_UNIT_POST_PROCESSING_SOURCE);
		gl.uniform1i(gl.getUniformLocation(crt, 'u_noise'), TEXTURE_UNIT_CRT_NOISE);
		this.resolution = gl.getUniformLocation(crt, 'u_resolution');
		this.srcTexel = gl.getUniformLocation(crt, 'u_srcTexelX');
		this.noiseOffset = gl.getUniformLocation(crt, 'u_noiseOffset');
		this.enableNoise = gl.getUniformLocation(crt, 'u_enableNoise');
		this.enableColorBleed = gl.getUniformLocation(crt, 'u_enableColorBleed');
		this.enableScanlines = gl.getUniformLocation(crt, 'u_enableScanlines');
		this.enableBlur = gl.getUniformLocation(crt, 'u_enableBlur');
		this.enableGlow = gl.getUniformLocation(crt, 'u_enableGlow');
		this.enableFringing = gl.getUniformLocation(crt, 'u_enableFringing');
		this.enableAperture = gl.getUniformLocation(crt, 'u_enableAperture');
		this.noiseIntensity = gl.getUniformLocation(crt, 'u_noiseIntensity');
		this.colorBleed = gl.getUniformLocation(crt, 'u_colorBleed');
		this.blurIntensity = gl.getUniformLocation(crt, 'u_blurIntensity');
		this.glowColor = gl.getUniformLocation(crt, 'u_glowColor');
		if (presenter.crtActive && presenter.enable_noise) this.createNoise();
	}

	private createNoise(): void {
		this.noise = this.backend.createTexture(crtNoiseTextureBytes(), CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT, {
			...RGBA8_LINEAR_TEXTURE_PARAMS, format: 'r8unorm', wrapS: TEXTURE_WRAP_REPEAT, wrapT: TEXTURE_WRAP_REPEAT,
		});
	}

	public draw(source: WebGLTexture, state?: CRTPipelineState, target: WebGLFramebuffer | null = null): void {
		const backend = this.backend, gl = backend.gl;
		backend.useProgram(state === undefined ? this.present : this.crt);
		if (state !== undefined) {
			gl.uniform2f(this.resolution, state.width, state.height);
			if (this.sourceWidth !== state.srcWidth) {
				this.sourceWidth = state.srcWidth;
				gl.uniform1f(this.srcTexel, 1 / state.srcWidth);
			}
			const opts = state.options;
			if (opts.applyNoise) {
				if (this.noise === undefined) this.createNoise();
				gl.uniform2f(this.noiseOffset, state.noisePhase & (CRT_NOISE_WIDTH - 1), state.noisePhase >>> 9);
				backend.setActiveTexture(TEXTURE_UNIT_CRT_NOISE);
				backend.bindTexture2D(this.noise);
			}
			gl.uniform1i(this.enableNoise, +opts.applyNoise);
			gl.uniform1i(this.enableColorBleed, +opts.applyColorBleed);
			gl.uniform1i(this.enableScanlines, +opts.applyScanlines);
			gl.uniform1i(this.enableBlur, +opts.applyBlur);
			gl.uniform1i(this.enableGlow, +opts.applyGlow);
			gl.uniform1i(this.enableFringing, +opts.applyFringing);
			gl.uniform1i(this.enableAperture, +opts.applyAperture);
			gl.uniform1f(this.noiseIntensity, opts.noiseIntensity);
			gl.uniform3f(this.colorBleed, opts.colorBleed[0], opts.colorBleed[1], opts.colorBleed[2]);
			gl.uniform1f(this.blurIntensity, opts.blurIntensity);
			gl.uniform3f(this.glowColor, opts.glowColor[0], opts.glowColor[1], opts.glowColor[2]);
		}
		const size = target === null ? this.presenter.canvasSize : this.presenter.offscreenCanvasSize;
		backend.drawFullscreen(source, target, size.x, size.y);
	}

	public dispose(): void {
		if (this.noise !== undefined) this.backend.destroyTexture(this.noise);
		this.backend.gl.deleteProgram(this.present);
		this.backend.gl.deleteProgram(this.crt);
	}
}
