import { fmix32 } from 'bmsx-common/hash';
import type { TextureHandle } from '../../backend/backend';
import type { CRTPipelineState } from '../../presentation_chain';
import type { VideoPresenter } from '../../video_presenter';
import { CRT_NOISE_PHASE_MASK, CRT_NOISE_WIDTH } from './noise';

// WebGL std140 and WGSL use the same five 16-byte rows. Both passes
// read one upload; the signal and screen never rewrite each other's state.
export const CRT_UNIFORM_BYTES = 80;

export function createCrtPassState(): CRTPipelineState {
	return { colorTex: null, signalTex: null, applyNoise: false, uniforms: new Float32Array(CRT_UNIFORM_BYTES / 4) };
}

export function writeCrtPassState(presenter: VideoPresenter, state: CRTPipelineState, frameIndex: number, history: TextureHandle): void {
	const { x: width, y: height } = presenter.canvasSize;
	const { x: srcWidth, y: srcHeight } = presenter.offscreenCanvasSize;
	const neighbours = presenter.enable_blur || presenter.enable_fringing || presenter.enable_scanlines || presenter.enable_aperture;
	// Only the enlarged footprint amortizes an intermediate RGBA8 surface.
	if (width === srcWidth * 2 && height === srcHeight * 2 && neighbours) {
		state.signalTex ??= presenter.backend.createColorTexture(srcWidth, srcHeight, false);
	} else if (state.signalTex !== null) {
		presenter.backend.destroyTexture(state.signalTex);
		state.signalTex = null;
	}
	state.colorTex = history;
	state.applyNoise = presenter.enable_noise;
	const out = state.uniforms;
	out[0] = width;
	out[1] = height;
	out[2] = 1 / srcWidth;
	out[3] = +neighbours;
	if (state.applyNoise) {
		const phase = fmix32(frameIndex) & CRT_NOISE_PHASE_MASK;
		out[4] = phase & (CRT_NOISE_WIDTH - 1);
		out[5] = phase >>> 9;
	}
	out[6] = state.applyNoise ? presenter.noiseIntensity : 0;
	out[7] = presenter.blurIntensity;
	out[8] = presenter.colorBleed[0];
	out[9] = presenter.colorBleed[1];
	out[10] = presenter.colorBleed[2];
	out[11] = +presenter.enable_colorbleed;
	out[12] = presenter.glowColor[0];
	out[13] = presenter.glowColor[1];
	out[14] = presenter.glowColor[2];
	out[15] = +presenter.enable_glow;
	out[16] = +presenter.enable_scanlines;
	out[17] = +presenter.enable_blur;
	out[18] = +presenter.enable_fringing;
	out[19] = +presenter.enable_aperture;
}
