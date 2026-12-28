struct CRTUniforms {
	resolution: vec2<f32>,
	srcTexelX: f32,
	neighbours: f32,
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
@group(0) @binding(1) var<uniform> u_view: GxDisplayView;
@group(1) @binding(0) var<uniform> u: CRTUniforms;
@group(1) @binding(1) var u_noise: texture_2d<f32>;
@group(1) @binding(2) var u_noiseSampler: sampler;

const LUMA = vec3<f32>(0.299, 0.587, 0.114);
override fromSignal: bool = false;

struct Beam {
	@builtin(position) pos: vec4<f32>,
	@location(0) uv: vec2<f32>,
	@location(1) leftUv: vec2<f32>,
	@location(2) rightUv: vec2<f32>,
	@location(3) noiseUv: vec2<f32>,
};

fn sourceSignal(input: Beam) -> vec4f {
	let center = gxSampleDisplay(u_texture, u_view, input.uv);
	var color = center;
	if (u.enableColorBleed != 0.0) { color += u.colorBleed; }

	// The horizontal beam and colour separation share their source taps.
	var edge = 0.0;
	if (u.neighbours != 0.0) {
		let left = gxSampleDisplay(u_texture, u_view, input.leftUv);
		let right = gxSampleDisplay(u_texture, u_view, input.rightUv);
		let blurred = (left + right) * 0.25 + center * 0.5;
		edge = smoothstep(0.01, 0.05, abs(dot(center - blurred, LUMA)));
		if (u.enableBlur != 0.0) { color = mix(color, blurred, u.blurIntensity * (1.0 - 0.75 * edge)); }
		if (u.enableFringing != 0.0) { color = mix(color, vec3<f32>(right.r, center.g, left.b), 0.11 * edge); }
	}
	return vec4f(color, edge);
}

@fragment fn signal(input: Beam) -> @location(0) vec4f {
	return sourceSignal(input);
}

@fragment fn main(input: Beam) -> @location(0) vec4f {
	return beam(input, 0.0);
}

@fragment fn noisy(input: Beam) -> @location(0) vec4f {
	let grain = textureSampleLevel(u_noise, u_noiseSampler, input.noiseUv, 0.0).r - 0.5;
	return beam(input, grain * u.noiseIntensity);
}

fn beam(input: Beam, grain: f32) -> vec4f {
	var sample: vec4f;
	if (fromSignal) {
		sample = textureLoad(u_texture, vec2u(input.pos.xy) >> vec2u(1u), 0);
	} else {
		sample = sourceSignal(input);
	}
	var color = sample.rgb;
	let edge = sample.a;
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
		// Complementary magenta/green columns average to unity per pair.
		// Bright phosphors spread into the gap, weakening the grille.
		let phase = 1.0 - 2.0 * step(0.5, fract(input.pos.x * 0.5));
		let grille = phase * (0.04 - 0.025 * lum) * beamWeight;
		color *= 1.0 + vec3f(grille, -grille, grille);
	}
	if (u.enableGlow != 0.0) { color += u.glowColor * (lum * lit); }
	return vec4<f32>(color * (lit * gain), 1.0);
}
