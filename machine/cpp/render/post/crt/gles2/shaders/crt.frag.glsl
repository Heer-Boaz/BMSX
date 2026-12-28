#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
precision highp sampler2D;
#else
precision mediump float;
#endif

#include "gx_gpu_display.glsl"

uniform sampler2D u_texture;
#ifdef BMSX_CRT_MALI
uniform sampler2D u_response;
uniform sampler2D u_mask;
#endif
uniform sampler2D u_noise;
uniform float u_noiseIntensity;
uniform vec3 u_colorBleed;
uniform float u_blurIntensity;
uniform vec3 u_glowColor;

varying vec2 v_texcoord;
varying float v_dx;
varying vec2 v_edge;
varying vec2 v_noiseUv;
varying vec2 v_mask;

// The program owner supplies the seven effect switches at compile time.
const vec3 LUMA = vec3(0.299, 0.587, 0.114);

void main() {
#ifdef BMSX_CRT_SCREEN
	vec4 signal = texture2D(u_texture, v_texcoord);
	vec3 color = signal.rgb;
	float edge = signal.a;
#else
	vec3 center = gxDisplayPixel(u_texture, v_texcoord);
	vec3 color = center;
	if (u_enableColorBleed) color += u_colorBleed;

	// PPSSPP-style channel taps double as the 1:2:1 horizontal beam
	// footprint. Edges retain detail and carry the red/blue separation.
	float edge = 0.0;
	if (BMSX_CRT_NEIGHBOURS) {
		// A full-width source already has a clamp-to-edge sampler.
		vec2 taps = v_texcoord.xx + vec2(-v_dx, v_dx);
#if !defined(BMSX_CRT_MALI) || defined(BMSX_CRT_CROP)
		taps = vec2(max(taps.x, v_edge.x), min(taps.y, v_edge.y));
#endif
		vec3 left = gxDisplayPixel(u_texture, vec2(taps.x, v_texcoord.y));
		vec3 right = gxDisplayPixel(u_texture, vec2(taps.y, v_texcoord.y));
		vec3 blurred = (left + right) * 0.25 + center * 0.5;
		float contrast = abs(dot(center - blurred, LUMA));
#ifdef BMSX_CRT_MALI
		edge = texture2D(u_response, vec2(contrast * 8.0, 0.5)).r;
#else
		edge = smoothstep(0.01, 0.05, contrast);
#endif
		if (u_enableBlur) color = mix(color, blurred, u_blurIntensity * (1.0 - 0.75 * edge));
		if (u_enableFringing) color = mix(color, vec3(right.r, center.g, left.b), 0.11 * edge);
	}
#endif

#ifdef BMSX_CRT_SIGNAL
	// The four display samples share these taps, but not the beam or grain.
	gl_FragColor = vec4(color, edge);
#else
	// Drive the phosphors, beam and grain from one signal, not the output
	// of each preceding effect. Beam and gap average to one unit of gain.
	float lum = dot(color, LUMA);
#ifdef BMSX_CRT_MALI
	float lit = texture2D(u_response, vec2(lum * 8.0, 0.5)).a;
	vec4 pattern = texture2D(u_mask, v_mask) * 2.0 - 1.0;
#else
	float lit = smoothstep(0.015, 0.060, lum);
#endif
	float beamWeight = (1.0 - edge) * lit;
	float gain = 1.0;
	if (u_enableScanlines) {
#ifdef BMSX_CRT_MALI
		float beam = pattern.a;
#else
		float beam = 1.0 - 2.0 * step(0.5, fract(v_mask.y));
#endif
		gain += beam * (0.036 + 0.028 * lum) * beamWeight;
	}
	if (u_enableNoise) {
		float grain = texture2D(u_noise, v_noiseUv).r - 0.5;
		gain += grain * u_noiseIntensity * (1.0 - 0.8 * lum) * lit;
	}
	if (u_enableAperture) {
		// Complementary magenta/green columns average to unity per pair.
		// Bright phosphors spread into the gap, weakening the grille.
		float strength = (0.04 - 0.025 * lum) * beamWeight;
#ifdef BMSX_CRT_MALI
		color *= 1.0 + pattern.rgb * strength;
#else
		float phase = 1.0 - 2.0 * step(0.5, fract(v_mask.x));
		float grille = phase * strength;
		color *= 1.0 + vec3(grille, -grille, grille);
#endif
	}
	if (u_enableGlow) color += u_glowColor * (lum * lit);
	gl_FragColor = vec4(color * (lit * gain), 1.0);
#endif
}
