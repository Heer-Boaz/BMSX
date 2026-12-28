import { CRT_NOISE_PHASE_MASK } from './noise';
import type { CRTPipelineState } from '../../presentation_chain';
import type { TextureHandle } from '../../backend/backend';
import type { VideoPresenter } from '../../video_presenter';
import { fmix32 } from 'bmsx-common/hash';
export function createCrtPassState(): CRTPipelineState {
	return {
		width: 0,
		height: 0,
		srcWidth: 0,
		noisePhase: 0,
		colorTex: null,
		options: {
			applyNoise: false,
			noiseIntensity: 0,
			applyColorBleed: false,
			colorBleed: [0, 0, 0],
			applyScanlines: false,
			applyBlur: false,
			applyGlow: false,
			applyFringing: false,
			applyAperture: false,
			blurIntensity: 0,
			glowColor: [0, 0, 0],
		},
	};
}

export function writeCrtPassState(presenter: VideoPresenter, state: CRTPipelineState, frameIndex: number, history: TextureHandle): void {
	const applyCrt = presenter.crt_postprocessing_enabled;
	state.width = presenter.canvasSize.x;
	state.height = presenter.canvasSize.y;
	state.srcWidth = presenter.offscreenCanvasSize.x;
	state.colorTex = history;
	const options = state.options;
	options.applyNoise = applyCrt && presenter.enable_noise;
	if (options.applyNoise) {
		state.noisePhase = fmix32(frameIndex) & CRT_NOISE_PHASE_MASK;
	}
	options.applyColorBleed = applyCrt && presenter.enable_colorbleed;
	options.applyScanlines = applyCrt && presenter.enable_scanlines;
	options.applyBlur = applyCrt && presenter.enable_blur;
	options.applyGlow = applyCrt && presenter.enable_glow;
	options.applyFringing = applyCrt && presenter.enable_fringing;
	options.applyAperture = applyCrt && presenter.enable_aperture;
	options.noiseIntensity = presenter.noiseIntensity;
	options.colorBleed[0] = presenter.colorBleed[0];
	options.colorBleed[1] = presenter.colorBleed[1];
	options.colorBleed[2] = presenter.colorBleed[2];
	options.blurIntensity = presenter.blurIntensity;
	options.glowColor[0] = presenter.glowColor[0];
	options.glowColor[1] = presenter.glowColor[1];
	options.glowColor[2] = presenter.glowColor[2];
}
