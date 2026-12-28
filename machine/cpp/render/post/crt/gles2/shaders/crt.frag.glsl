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
#ifdef BMSX_CRT_MALI
varying vec2 v_mask;
varying vec2 v_phase;
#else
varying float v_triad;
#endif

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
		// Clamp to the visible texel centres, not the padded backing.
		vec3 left = gxDisplayPixel(u_texture, vec2(max(v_texcoord.x - v_dx, v_edge.x), v_texcoord.y));
		vec3 right = gxDisplayPixel(u_texture, vec2(min(v_texcoord.x + v_dx, v_edge.y), v_texcoord.y));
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

	// Drive the phosphors, beam and grain from one signal, not the output
	// of each preceding effect. Beam and gap average to one unit of gain.
	float lum = dot(color, LUMA);
#ifdef BMSX_CRT_MALI
	float lit = texture2D(u_response, vec2(lum * 8.0, 0.5)).a;
	vec4 pattern = texture2D(u_mask, v_mask * vec2(1.0/3.0, 1.0)) * 2.0 - 1.0;
#else
	float lit = smoothstep(0.015, 0.060, lum);
#endif
	float beamWeight = (1.0 - edge) * lit;
	float gain = 1.0;
	if (u_enableScanlines) {
#ifdef BMSX_CRT_MALI
		float beam = pattern.a;
#else
		float beam = 1.0 - 2.0 * step(0.5, fract(gl_FragCoord.y * 0.5));
#endif
		gain += beam * (0.036 + 0.028 * lum) * beamWeight;
	}
	if (u_enableNoise) {
#ifdef BMSX_CRT_MALI
		float grain = texture2D(u_noise, fract(v_noiseUv) + v_phase).r - 0.5;
#else
		float grain = texture2D(u_noise, v_noiseUv).r - 0.5;
#endif
		gain += grain * u_noiseIntensity * (1.0 - 0.8 * lum) * lit;
	}
	if (u_enableAperture) {
#ifdef BMSX_CRT_MALI
		color *= 1.0 + pattern.rgb * (0.08 * beamWeight);
#else
		float triad = fract(v_triad);
		float gb = step(1.0 / 3.0, triad);
		float b = step(2.0 / 3.0, triad);
		vec3 channel = vec3(1.0 - gb, gb - b, b);
		float strength = 0.08 * beamWeight;
		color *= 1.0 + strength * (channel * 2.0 - 1.0);
#endif
	}
	if (u_enableGlow) color += u_glowColor * (lum * lit);
	gl_FragColor = vec4(color * (lit * gain), 1.0);
}
