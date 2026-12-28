#version 300 es
precision highp float;
precision highp sampler2D;

#include "gx_gpu_display.glsl"

uniform sampler2D u_texture;
uniform sampler2D u_noise;
uniform vec2 u_resolution;
uniform bool u_enableNoise;
uniform bool u_enableColorBleed;
uniform bool u_enableScanlines;
uniform bool u_enableBlur;
uniform bool u_enableGlow;
uniform bool u_enableFringing;
uniform bool u_enableAperture;

uniform float u_noiseIntensity;
uniform vec3 u_colorBleed;
uniform float u_blurIntensity;
uniform vec3 u_glowColor;

in vec2 v_texcoord;
in vec2 v_left;
in vec2 v_right;
in vec2 v_noiseUv;
out vec4 outputColor;

const vec3 LUMA = vec3(0.299, 0.587, 0.114);

void main() {
	vec3 center = gxDisplayPixel(u_texture, v_texcoord);
	vec3 color = center;
	if (u_enableColorBleed) color += u_colorBleed;

	// PPSSPP-style channel taps double as the 1:2:1 horizontal beam
	// footprint. Edges retain detail and carry the red/blue separation.
	float edge = 0.0;
	if (u_enableBlur || u_enableFringing || u_enableScanlines || u_enableAperture) {
		vec3 left = gxDisplayPixel(u_texture, v_left);
		vec3 right = gxDisplayPixel(u_texture, v_right);
		vec3 blurred = (left + right) * 0.25 + center * 0.5;
		edge = smoothstep(0.01, 0.05, abs(dot(center - blurred, LUMA)));
		if (u_enableBlur) color = mix(color, blurred, u_blurIntensity * (1.0 - 0.75 * edge));
		if (u_enableFringing) color = mix(color, vec3(right.r, center.g, left.b), 0.11 * edge);
	}

	// Drive the phosphors, beam and grain from one signal, not the output
	// of each preceding effect. Beam and gap average to one unit of gain.
	float lum = dot(color, LUMA);
	float lit = smoothstep(0.015, 0.060, lum);
	float beamWeight = (1.0 - edge) * lit;
	float gain = 1.0;
	if (u_enableScanlines) {
		float beam = 1.0 - 2.0 * step(0.5, fract((u_resolution.y - gl_FragCoord.y) * 0.5));
		gain += beam * (0.036 + 0.028 * lum) * beamWeight;
	}
	if (u_enableNoise) {
		vec2 grain = texture(u_noise, v_noiseUv).rg - vec2(0.5);
		gain += dot(grain, vec2(0.65, 0.35)) * u_noiseIntensity * (1.0 - 0.8 * lum) * lit;
	}
	if (u_enableAperture) {
		float triad = fract(gl_FragCoord.x / 3.0);
		float gb = step(1.0 / 3.0, triad);
		float b = step(2.0 / 3.0, triad);
		vec3 channel = vec3(1.0 - gb, gb - b, b);
		float strength = 0.08 * beamWeight;
		color *= 1.0 + strength * (channel * 2.0 - 1.0);
	}
	if (u_enableGlow) color += u_glowColor * (lum * lit);
	outputColor = vec4(color * (lit * gain), 1.0);
}
