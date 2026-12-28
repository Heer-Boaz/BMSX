import type { DeviceQuantizePipelineState } from '../../../presentation_chain';
import type { WebGLBackend } from '../../../backend/webgl/backend';
import { buildGxGpuDisplayProgram } from '../../../backend/webgl/gx_gpu_display';
import { TEXTURE_UNIT_DEVICE_QUANTIZE_LUT, TEXTURE_UNIT_POST_PROCESSING_SOURCE } from '../../../backend/webgl/constants';
import { RGBA8_LINEAR_TEXTURE_PARAMS } from '../../../backend/texture_params';
import fragment from './shaders/device_quantize.frag.glsl';
import vertex from '../../webgl/shaders/fullscreen.vert.glsl';
import { DEVICE_QUANTIZE_LUT_HEIGHT, DEVICE_QUANTIZE_LUTS, DEVICE_QUANTIZE_LUT_WIDTH } from '../lut';

export class WebGLDeviceQuantize {
	private readonly program: WebGLProgram;
	private readonly resolution: WebGLUniformLocation;
	private readonly lutTextures: WebGLTexture[];
	private revision = -1;

	constructor(private readonly backend: WebGLBackend) {
		const gl = backend.gl;
		this.program = buildGxGpuDisplayProgram(backend, vertex, fragment, 'DeviceQuantize');
		backend.useProgram(this.program);
		this.resolution = gl.getUniformLocation(this.program, 'u_resolution');
		gl.uniform1i(gl.getUniformLocation(this.program, 'u_texture'), TEXTURE_UNIT_POST_PROCESSING_SOURCE);
		gl.uniform1i(gl.getUniformLocation(this.program, 'u_quantize_lut'), TEXTURE_UNIT_DEVICE_QUANTIZE_LUT);
		this.lutTextures = DEVICE_QUANTIZE_LUTS.map(lut => backend.createTexture(
			lut.texture, DEVICE_QUANTIZE_LUT_WIDTH, DEVICE_QUANTIZE_LUT_HEIGHT, RGBA8_LINEAR_TEXTURE_PARAMS));
	}

	public draw(state: DeviceQuantizePipelineState, framebuffer: WebGLFramebuffer): void {
		const backend = this.backend;
		backend.useProgram(this.program);
		if (this.revision !== state.configurationRevision) {
			backend.gl.uniform2f(this.resolution, state.width, state.height);
			backend.setActiveTexture(TEXTURE_UNIT_DEVICE_QUANTIZE_LUT);
			backend.bindTexture2D(this.lutTextures[state.luts === DEVICE_QUANTIZE_LUTS[0] ? 0 : 1]);
			this.revision = state.configurationRevision;
		}
		backend.drawFullscreen(state.colorTex as WebGLTexture, framebuffer, state.width, state.height);
	}

	public dispose(): void {
		for (const lut of this.lutTextures) this.backend.destroyTexture(lut);
		this.backend.gl.deleteProgram(this.program);
	}
}
