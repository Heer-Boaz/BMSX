#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
precision highp sampler2D;
#else
precision mediump float;
#endif

#include "gx_gpu_display.glsl"

uniform sampler2D u_texture;
uniform sampler2D u_noise;
uniform float u_noiseIntensity;
uniform vec3 u_colorBleed;
uniform float u_blurIntensity;
uniform vec3 u_glowColor;

varying vec2 v_texcoord;
varying vec2 v_left;
varying vec2 v_right;
#ifdef BMSX_DISPLAY_VIEW
varying vec2 v_edge;
#endif
varying vec2 v_noiseUv;
varying float v_triad;

// The program owner supplies the seven effect switches at compile time.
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
#ifdef BMSX_DISPLAY_VIEW
		// Clamp to the display crop without making either Mali texture fetch dependent.
		if (v_edge.x < 0.0) left = center;
		if (v_edge.y <= 0.0) right = center;
#endif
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
		float beam = 1.0 - 2.0 * step(0.5, fract(gl_FragCoord.y * 0.5));
		gain += beam * (0.036 + 0.028 * lum) * beamWeight;
	}
	if (u_enableNoise) {
		vec2 grain = texture2D(u_noise, v_noiseUv).rg - vec2(0.5);
		gain += dot(grain, vec2(0.65, 0.35)) * u_noiseIntensity * (1.0 - 0.8 * lum) * lit;
	}
	if (u_enableAperture) {
		float triad = fract(v_triad);
		float gb = step(1.0 / 3.0, triad);
		float b = step(2.0 / 3.0, triad);
		vec3 channel = vec3(1.0 - gb, gb - b, b);
		float strength = 0.08 * beamWeight;
		color *= 1.0 + strength * (channel * 2.0 - 1.0);
	}
	if (u_enableGlow) color += u_glowColor * (lum * lit);
	gl_FragColor = vec4(color * (lit * gain), 1.0);
}
