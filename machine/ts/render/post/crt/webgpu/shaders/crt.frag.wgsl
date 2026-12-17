struct CRTUniforms {
	src: vec4<f32>,
	flags0: vec4<f32>,
	flags1: vec4<f32>,
	// w: target pixels per source pixel, 1 or 2.
	params: vec4<f32>,
	colorBleed: vec4<f32>,
	glowColor: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: CRTUniforms;
@group(0) @binding(1) var u_texture: texture_2d<f32>;
@group(0) @binding(2) var u_sampler: sampler;
@group(0) @binding(3) var u_noise: texture_2d<f32>;

const LUMA = vec3<f32>(0.299, 0.587, 0.114);
const APERTURE_STRENGTH = 0.08;
const FRINGING_BASE_PX = 0.8;
const FRINGING_QUAD_COEF = 2.5;
const FRINGING_CONTRAST_COEF = 0.4;
const FRINGING_MIX = 0.11;
const FRINGING_OFFSET = 0.5;
const ONE_THIRD = 1.0 / 3.0;
const TWO_THIRDS = 2.0 / 3.0;
const BLACK_CUTOFF = 0.015;
const BLACK_SOFT = 0.060;
const SCANLINE_DEPTH = 0.07;

struct BlurContrast {
	center: vec3<f32>,
	blurred: vec3<f32>,
	contrast: f32,
};

fn enabled(flag: f32) -> bool {
	return flag != 0.0;
}

// The source magnifies with linear filtering and minifies with nearest. The
// taps choose their filter by biasing the level of detail: neighbouring taps
// a texel or more apart would otherwise count as minification.
const NEAREST_BIAS = 2.0;
const LINEAR_BIAS = -2.0;

fn sampleColor(uv: vec2<f32>) -> vec3<f32> {
	return textureSampleBias(u_texture, u_sampler, uv, NEAREST_BIAS).rgb;
}

// Per axis, the blur kernel weighs the centre, the near neighbour and the far
// neighbour 10:5:1, and the contrast kernel 2:1:0. One linear tap a third of a
// texel from the centre towards the near neighbour weighs centre and that
// neighbour 2:1 in both axes: it is the contrast neighbourhood exactly and it
// stands in for the blur without the far neighbour's 1/16. At scale 2 the near
// neighbour lies on the fragment's side of its source pixel; at scale 1 it is
// the next one.
fn applyBlurAndContrast(uv: vec2<f32>, sourcePixel: vec2<f32>, nearBefore: vec2<f32>, nearAfter: vec2<f32>) -> BlurContrast {
	let nearUv = select(nearBefore, nearAfter, (fract(sourcePixel) >= vec2<f32>(0.5)) | vec2<bool>(u.params.w != 2.0));
	let center = sampleColor(uv);
	let near = textureSampleBias(u_texture, u_sampler, nearUv, LINEAR_BIAS).rgb;
	return BlurContrast(center, near, abs(dot(center, LUMA) - dot(near * 9.0 - center, LUMA) * 0.125));
}

// Beam and gap alternate per target line: at scale 2 the beam lights the upper
// half of each source line, at scale 1 every other source line.
fn applyScanlines(colorLinear: vec3<f32>, sourceY: f32) -> vec3<f32> {
	let phase = 1.0 - 2.0 * step(0.5, fract(sourceY * (u.params.w * 0.5)));
	let lum = dot(colorLinear, LUMA);
	let amplitude = mix(SCANLINE_DEPTH, 0.12, lum);
	var m = 1.0 - amplitude * (0.5 - 0.5 * phase);
	m /= 1.0 - 0.5 * amplitude;
	let k = smoothstep(BLACK_CUTOFF, BLACK_SOFT, lum);
	return colorLinear * (1.0 + k * (m - 1.0));
}

fn applyApertureMask(colorLinear: vec3<f32>, sourceX: f32) -> vec3<f32> {
	// A triad spans three target pixels.
	let p = fract(sourceX * (u.params.w * ONE_THIRD));
	let greenOrBlue = step(ONE_THIRD, p);
	let blue = step(TWO_THIRDS, p);
	let apertureChannel = vec3<f32>(1.0 - greenOrBlue, greenOrBlue - blue, blue);
	let maskDelta = APERTURE_STRENGTH * (apertureChannel * 2.0 - vec3<f32>(1.0));
	let lum = dot(colorLinear, LUMA);
	let k = sqrt(smoothstep(0.0, 0.25, lum));
	return colorLinear * (vec3<f32>(1.0) + k * maskDelta);
}

fn applyFringing(color: vec3<f32>, uv: vec2<f32>, centerGreen: f32, contrast: f32, mixAmount: f32) -> vec3<f32> {
	let dUV = uv - vec2<f32>(FRINGING_OFFSET);
	let d = length(dUV) / length(vec2<f32>(0.5));
	var dir = vec2<f32>(1.0, 0.0);
	if (d > 0.0) {
		dir = dUV / d;
	}
	let shiftPx = FRINGING_BASE_PX + FRINGING_QUAD_COEF * (d * d) + FRINGING_CONTRAST_COEF * contrast;
	// A nearest tap a shift away from the texel centre reads the texel
	// floor(0.5 + shift) further on. Naming that texel keeps the tap on a
	// texel centre, which fp16 coordinates (Mali-400) still hit.
	let shift = dir * shiftPx;
	let fringed = vec3<f32>(
		sampleColor(uv + floor(vec2<f32>(0.5) + shift) * u.src.zw).r,
		centerGreen,
		sampleColor(uv + floor(vec2<f32>(0.5) - shift) * u.src.zw).b,
	);
	return mix(color, fringed, mixAmount);
}

fn applyNoise(color: vec3<f32>, sourcePixel: vec2<f32>) -> vec3<f32> {
	// One grain per target pixel.
	let coord = (vec2<u32>(sourcePixel * u.params.w) + vec2<u32>(vec2<f32>(u.flags0.x, u.params.z))) % vec2<u32>(512, 256);
	let grain = textureLoad(u_noise, vec2<i32>(coord), 0).rg - vec2<f32>(0.5);
	let lum = dot(color, LUMA);
	let n = mix(grain.r, grain.g, 0.35);
	let k = smoothstep(BLACK_CUTOFF, BLACK_SOFT, lum);
	let amp = u.params.x * mix(0.2, 1.0, 1.0 - lum);
	return color * (n * amp * k);
}

@fragment
fn main(@location(0) uv: vec2<f32>, @location(1) nearBefore: vec2<f32>, @location(2) nearAfter: vec2<f32>) -> @location(0) vec4<f32> {
	let sourcePixel = uv * u.src.xy;
	var bc: BlurContrast;
	if (enabled(u.flags1.x) || enabled(u.flags1.z) || enabled(u.flags1.w) || enabled(u.flags0.w)) {
		bc = applyBlurAndContrast(uv, sourcePixel, nearBefore, nearAfter);
	} else {
		let center = sampleColor(uv);
		bc = BlurContrast(center, center, 0.0);
	}
	var color = bc.center;

	if (enabled(u.flags0.z)) {
		color += u.colorBleed.rgb;
	}

	let edge = smoothstep(0.01, 0.05, bc.contrast);

	if (enabled(u.flags1.x)) {
		let blurK = mix(0.25, 1.0, 1.0 - edge) * u.params.y;
		color = mix(color, bc.blurred, blurK);
	}

	if (enabled(u.flags1.z)) {
		color = applyFringing(color, uv, bc.center.g, bc.contrast, FRINGING_MIX * edge);
	}

	if (enabled(u.flags0.w)) {
		let scanlined = applyScanlines(color, sourcePixel.y);
		color = mix(scanlined, color, edge);
	}

	if (enabled(u.flags1.w)) {
		let aperture = applyApertureMask(color, sourcePixel.x);
		color = mix(aperture, color, edge);
	}

	if (enabled(u.flags1.y)) {
		let brightness = dot(color, LUMA);
		let k = smoothstep(BLACK_CUTOFF, BLACK_SOFT, brightness);
		color += u.glowColor.rgb * brightness * k;
	}

	if (enabled(u.flags0.y)) {
		color += applyNoise(color, sourcePixel);
	}

	let keep = smoothstep(BLACK_CUTOFF, BLACK_SOFT, dot(color, LUMA));
	color *= keep;
	return vec4<f32>(color, 1.0);
}
