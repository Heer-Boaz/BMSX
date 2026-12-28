#version 300 es
precision highp float;
precision highp sampler2D;

#ifndef BMSX_CRT_SCREEN
#include "gx_gpu_display.glsl"
#endif
#include "crt_uniforms.glsl"

uniform sampler2D u_texture;
uniform sampler2D u_noise;

in vec2 v_texcoord;
in vec2 v_left;
in vec2 v_right;
in vec2 v_noiseUv;
out vec4 outputColor;

const vec3 LUMA = vec3(0.299, 0.587, 0.114);

void main() {
#ifdef BMSX_CRT_SCREEN
	vec4 signal = texture(u_texture, v_texcoord);
	vec3 color = signal.rgb;
	float edge = signal.a;
#else
	vec3 center = gxDisplayPixel(u_texture, v_texcoord);
	vec3 color = center;
	if (u.enableColorBleed != 0.0) color += u.colorBleed;

	// PPSSPP-style channel taps double as the 1:2:1 horizontal beam
	// footprint. Edges retain detail and carry the red/blue separation.
	float edge = 0.0;
	if (u.neighbours != 0.0) {
		vec3 left = gxDisplayPixel(u_texture, v_left);
		vec3 right = gxDisplayPixel(u_texture, v_right);
		vec3 blurred = (left + right) * 0.25 + center * 0.5;
		edge = smoothstep(0.01, 0.05, abs(dot(center - blurred, LUMA)));
		if (u.enableBlur != 0.0) color = mix(color, blurred, u.blurIntensity * (1.0 - 0.75 * edge));
		if (u.enableFringing != 0.0) color = mix(color, vec3(right.r, center.g, left.b), 0.11 * edge);
	}
#endif

#ifdef BMSX_CRT_SIGNAL
	outputColor = vec4(color, edge);
#else
	// Drive the phosphors, beam and grain from one signal, not the output
	// of each preceding effect. Beam and gap average to one unit of gain.
	float lum = dot(color, LUMA);
	float lit = smoothstep(0.015, 0.060, lum);
	float beamWeight = (1.0 - edge) * lit;
	float gain = 1.0;
	if (u.enableScanlines != 0.0) {
		float beam = 1.0 - 2.0 * step(0.5, fract((u.resolution.y - gl_FragCoord.y) * 0.5));
		gain += beam * (0.036 + 0.028 * lum) * beamWeight;
	}
	if (u.noiseIntensity != 0.0) {
		float grain = texture(u_noise, v_noiseUv).r - 0.5;
		gain += grain * u.noiseIntensity * (1.0 - 0.8 * lum) * lit;
	}
	if (u.enableAperture != 0.0) {
		// Complementary magenta/green columns average to unity per pair.
		// Bright phosphors spread into the gap, weakening the grille.
		float phase = 1.0 - 2.0 * step(0.5, fract(gl_FragCoord.x * 0.5));
		float grille = phase * (0.04 - 0.025 * lum) * beamWeight;
		color *= 1.0 + vec3(grille, -grille, grille);
	}
	if (u.enableGlow != 0.0) color += u.glowColor * (lum * lit);
	outputColor = vec4(color * (lit * gain), 1.0);
#endif
}
