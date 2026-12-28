export const TEXTURE_WRAP_REPEAT = 0x2901;
export const TEXTURE_WRAP_CLAMP_TO_EDGE = 0x812f;
export const TEXTURE_FILTER_NEAREST = 0x2600;

export type SampledTextureFormat = 'rgba8unorm' | 'rgba8unorm-srgb' | 'r8unorm';

export interface TextureParams {
	wrapS: number;
	wrapT: number;
	minFilter: number;
	magFilter: number;
	format: SampledTextureFormat;
}

export const RGBA8_SRGB_TEXTURE_PARAMS: Readonly<TextureParams> = Object.freeze({
	wrapS: TEXTURE_WRAP_CLAMP_TO_EDGE,
	wrapT: TEXTURE_WRAP_CLAMP_TO_EDGE,
	minFilter: TEXTURE_FILTER_NEAREST,
	magFilter: TEXTURE_FILTER_NEAREST,
	format: 'rgba8unorm-srgb',
});

export const RGBA8_LINEAR_TEXTURE_PARAMS: Readonly<TextureParams> = Object.freeze({
	wrapS: TEXTURE_WRAP_CLAMP_TO_EDGE,
	wrapT: TEXTURE_WRAP_CLAMP_TO_EDGE,
	minFilter: TEXTURE_FILTER_NEAREST,
	magFilter: TEXTURE_FILTER_NEAREST,
	format: 'rgba8unorm',
});
