struct CRTUniforms {
	resolution: vec2<f32>,
	srcTexelX: f32,
	noiseOffset: vec2<f32>,
	noiseIntensity: f32,
	blurIntensity: f32,
	colorBleed: vec3<f32>,
	enableColorBleed: f32,
	glowColor: vec3<f32>,
	enableGlow: f32,
	enableScanlines: f32,
	enableBlur: f32,
	enableFringing: f32,
	enableAperture: f32,
};

@group(0) @binding(0) var u_texture: texture_2d<f32>;
@group(0) @binding(1) var u_sampler: sampler;
@group(1) @binding(0) var<uniform> u: CRTUniforms;
@group(1) @binding(1) var u_noise: texture_2d<f32>;
@group(1) @binding(2) var u_noiseSampler: sampler;

const LUMA = vec3<f32>(0.299, 0.587, 0.114);

struct Beam {
	@builtin(position) pos: vec4<f32>,
	@location(0) uv: vec2<f32>,
	@location(1) leftUv: vec2<f32>,
	@location(2) rightUv: vec2<f32>,
	@location(3) noiseUv: vec2<f32>,
};

@fragment fn main(input: Beam) -> @location(0) vec4f {
	return beam(input, 0.0);
}

@fragment fn noisy(input: Beam) -> @location(0) vec4f {
	let grain = textureSampleLevel(u_noise, u_noiseSampler, input.noiseUv, 0.0).rg - vec2f(0.5);
	return beam(input, dot(grain, vec2f(0.65, 0.35)) * u.noiseIntensity);
}

fn beam(input: Beam, grain: f32) -> vec4f {
	let center = textureSampleLevel(u_texture, u_sampler, input.uv, 0.0).rgb;
	var color = center;
	if (u.enableColorBleed != 0.0) { color += u.colorBleed; }

	// The horizontal beam and colour separation share their source taps.
	var edge = 0.0;
	if (u.enableBlur != 0.0 || u.enableFringing != 0.0 || u.enableScanlines != 0.0 || u.enableAperture != 0.0) {
		let left = textureSampleLevel(u_texture, u_sampler, input.leftUv, 0.0).rgb;
		let right = textureSampleLevel(u_texture, u_sampler, input.rightUv, 0.0).rgb;
		let blurred = (left + right) * 0.25 + center * 0.5;
		edge = smoothstep(0.01, 0.05, abs(dot(center - blurred, LUMA)));
		if (u.enableBlur != 0.0) { color = mix(color, blurred, u.blurIntensity * (1.0 - 0.75 * edge)); }
		if (u.enableFringing != 0.0) { color = mix(color, vec3<f32>(right.r, center.g, left.b), 0.11 * edge); }
	}

	let lum = dot(color, LUMA);
	let lit = smoothstep(0.015, 0.060, lum);
	let beamWeight = (1.0 - edge) * lit;
	var gain = 1.0;
	if (u.enableScanlines != 0.0) {
		let beam = 1.0 - 2.0 * step(0.5, fract(input.pos.y * 0.5));
		gain += beam * (0.036 + 0.028 * lum) * beamWeight;
	}
	gain += grain * (1.0 - 0.8 * lum) * lit;
	if (u.enableAperture != 0.0) {
		let triad = fract(input.pos.x / 3.0);
		let gb = step(1.0 / 3.0, triad);
		let b = step(2.0 / 3.0, triad);
		let channel = vec3<f32>(1.0 - gb, gb - b, b);
		let strength = 0.08 * beamWeight;
		color *= 1.0 + strength * (channel * 2.0 - 1.0);
	}
	if (u.enableGlow != 0.0) { color += u.glowColor * (lum * lit); }
	return vec4<f32>(color * (lit * gain), 1.0);
}
