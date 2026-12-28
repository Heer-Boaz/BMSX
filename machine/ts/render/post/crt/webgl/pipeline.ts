import { crtNoiseTextureBytes, CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT } from '../noise';
import { CRT_UNIFORM_BYTES } from '../state';
import { RGBA8_LINEAR_TEXTURE_PARAMS, TEXTURE_WRAP_REPEAT } from '../../../backend/texture_params';
import type { CRTPipelineState } from '../../../presentation_chain';
import type { WebGLBackend } from '../../../backend/webgl/backend';
import { buildGxGpuDisplayProgram } from '../../../backend/webgl/gx_gpu_display';
import type { VideoPresenter } from '../../../video_presenter';
import { TEXTURE_UNIT_POST_PROCESSING_SOURCE, TEXTURE_UNIT_CRT_NOISE } from '../../../backend/webgl/constants';
import uniforms from './shaders/crt_uniforms.glsl';
import fragment from './shaders/crt.frag.glsl';
import presentFragment from './shaders/present.frag.glsl';
import vertex from './shaders/crt.vert.glsl';
import fullscreenVertex from '../../webgl/shaders/fullscreen.vert.glsl';

const CRT_BINDING = 5;
const crtVertex = vertex.replace('#include "crt_uniforms.glsl"', uniforms);
const crtFragment = fragment.replace('#include "crt_uniforms.glsl"', uniforms);

export class WebGLDisplay {
	private readonly plain: WebGLProgram;
	private direct: WebGLProgram;
	private signal: WebGLProgram;
	private screen: WebGLProgram;
	private buffer: WebGLBuffer;
	private noise: WebGLTexture;

	constructor(private readonly backend: WebGLBackend, private readonly presenter: VideoPresenter) {
		const gl = backend.gl;
		this.plain = buildGxGpuDisplayProgram(backend, fullscreenVertex, presentFragment, 'Present');
		backend.useProgram(this.plain);
		gl.uniform1i(gl.getUniformLocation(this.plain, 'u_texture'), TEXTURE_UNIT_POST_PROCESSING_SOURCE);
	}

	private createCRT(stage: 'direct' | 'signal' | 'screen'): WebGLProgram {
		const backend = this.backend, gl = backend.gl;
		const program = stage === 'screen'
			? backend.buildProgram(crtVertex, crtFragment, 'CRT Screen', '#define BMSX_CRT_SCREEN 1\n')
			: buildGxGpuDisplayProgram(backend, crtVertex, crtFragment, 'CRT ' + stage, stage === 'signal' ? '#define BMSX_CRT_SIGNAL 1\n' : '');
		backend.useProgram(program);
		gl.uniformBlockBinding(program, gl.getUniformBlockIndex(program, 'CRTUniforms'), CRT_BINDING);
		gl.uniform1i(gl.getUniformLocation(program, 'u_texture'), TEXTURE_UNIT_POST_PROCESSING_SOURCE);
		if (stage !== 'signal') gl.uniform1i(gl.getUniformLocation(program, 'u_noise'), TEXTURE_UNIT_CRT_NOISE);
		return program;
	}

	public present(source: WebGLTexture, target: WebGLFramebuffer | null = null): void {
		this.backend.useProgram(this.plain);
		const size = target === null ? this.presenter.canvasSize : this.presenter.offscreenCanvasSize;
		this.backend.drawFullscreen(source, target, size.x, size.y);
	}

	public renderCRT(state: CRTPipelineState, target: WebGLFramebuffer | null): void {
		const backend = this.backend;
		this.buffer ??= backend.createUniformBuffer(CRT_UNIFORM_BYTES, 'dynamic');
		backend.updateUniformBuffer(this.buffer, state.uniforms);
		backend.bindUniformBufferRange(CRT_BINDING, this.buffer, 0, CRT_UNIFORM_BYTES);
		let source = state.colorTex as WebGLTexture;
		if (target !== null) {
			const size = this.presenter.offscreenCanvasSize;
			backend.useProgram(this.signal ??= this.createCRT('signal'));
			backend.drawFullscreen(source, target, size.x, size.y);
			source = state.signalTex as WebGLTexture;
			backend.useProgram(this.screen ??= this.createCRT('screen'));
		} else {
			backend.useProgram(this.direct ??= this.createCRT('direct'));
		}
		if (state.applyNoise) {
			this.noise ??= backend.createTexture(crtNoiseTextureBytes(), CRT_NOISE_WIDTH, CRT_NOISE_HEIGHT, {
				...RGBA8_LINEAR_TEXTURE_PARAMS, format: 'r8unorm', wrapS: TEXTURE_WRAP_REPEAT, wrapT: TEXTURE_WRAP_REPEAT,
			});
			backend.setActiveTexture(TEXTURE_UNIT_CRT_NOISE);
			backend.bindTexture2D(this.noise);
		}
		const size = this.presenter.canvasSize;
		backend.drawFullscreen(source, null, size.x, size.y);
	}

	public dispose(): void {
		if (this.noise) this.backend.destroyTexture(this.noise);
		if (this.buffer) this.backend.destroyBuffer(this.buffer);
		const gl = this.backend.gl;
		gl.deleteProgram(this.plain);
		if (this.direct) gl.deleteProgram(this.direct);
		if (this.signal) gl.deleteProgram(this.signal);
		if (this.screen) gl.deleteProgram(this.screen);
	}
}
