#version 300 es
precision highp float;

uniform sampler2D u_texture;
uniform vec2 u_srcResolution;
uniform vec2 u_srcTexel;
// Target pixels per source pixel: 1 or 2.
uniform float u_targetScale;

uniform sampler2D u_noise;
uniform vec2 u_noiseOffset;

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

const vec3 LUMA = vec3(0.299, 0.587, 0.114);

const float APERTURE_STRENGTH = 0.08;
const float FRINGING_BASE_PX       = 0.8;
const float FRINGING_QUAD_COEF     = 2.5;
const float FRINGING_CONTRAST_COEF = 0.4;
const float FRINGING_MIX           = 0.11;

const float FRINGING_OFFSET = 0.5;
const float ONE_THIRD = 1.0 / 3.0;
const float TWO_THIRDS = 2.0 / 3.0;

const float BLACK_CUTOFF = 0.015;
const float BLACK_SOFT   = 0.060;

in vec2 v_texcoord;
in vec2 v_nearBefore;
in vec2 v_nearAfter;
out vec4 outputColor;


struct BlurContrast { vec3 center; vec3 blurred; float contrast; };

// The source magnifies with LINEAR filtering and minifies with NEAREST. The
// taps choose their filter by biasing the level of detail: neighbouring taps
// a texel or more apart would otherwise count as minification.
const float NEAREST_BIAS = 2.0;
const float LINEAR_BIAS = -2.0;

// Per axis, the blur kernel weighs the centre, the near neighbour and the far
// neighbour 10:5:1, and the contrast kernel 2:1:0. One LINEAR tap a third of a
// texel from the centre towards the near neighbour weighs centre and that
// neighbour 2:1 in both axes: it is the contrast neighbourhood exactly and it
// stands in for the blur without the far neighbour's 1/16. At scale 2 the near
// neighbour lies on the fragment's side of its source pixel; at scale 1 it is
// the next one.
BlurContrast applyBlurAndContrast(vec2 uv, vec2 sourcePixel){
	vec2 after = u_targetScale == 2.0 ? step(vec2(0.5), fract(sourcePixel)) : vec2(1.0);
	vec2 nearUv = vec2(after.x > 0.0 ? v_nearAfter.x : v_nearBefore.x, after.y > 0.0 ? v_nearAfter.y : v_nearBefore.y);
	BlurContrast bc;
	bc.center = texture(u_texture, uv, NEAREST_BIAS).rgb;
	bc.blurred = texture(u_texture, nearUv, LINEAR_BIAS).rgb;
	bc.contrast = abs(dot(bc.center, LUMA) - dot(bc.blurred * 9.0 - bc.center, LUMA) * 0.125);
	return bc;
}

const float SCANLINE_DEPTH = 0.07;

// Beam and gap alternate per target line: at scale 2 the beam lights the upper
// half of each source line, at scale 1 every other source line.
vec3 applyScanlines(vec3 colorLinear, float sourceY){
	float phase = 1.0 - 2.0 * step(0.5, fract(sourceY * (u_targetScale * 0.5)));

	float lum = dot(colorLinear, LUMA);
	float A   = mix(SCANLINE_DEPTH, 0.12, lum);

	float m = 1.0 - A * (0.5 - 0.5 * phase);
	m      /= (1.0 - 0.5 * A);

	float k = smoothstep(BLACK_CUTOFF, BLACK_SOFT, lum);
	return colorLinear * (1.0 + k * (m - 1.0));
}

// A triad spans three target pixels.
vec3 applyApertureMask(vec3 colorLinear, float sourceX){
	float p = fract(sourceX * (u_targetScale * ONE_THIRD));
	float greenOrBlue = step(ONE_THIRD, p);
	float blue = step(TWO_THIRDS, p);
	vec3 apertureChannel = vec3(1.0 - greenOrBlue, greenOrBlue - blue, blue);
	vec3 maskDelta = APERTURE_STRENGTH * (apertureChannel * 2.0 - 1.0);

	float lum = dot(colorLinear, LUMA);
	float k   = smoothstep(0.0, 0.25, lum);
	k = sqrt(k);
	return colorLinear * (1.0 + k * maskDelta);
}

vec3 applyFringing(vec3 color, vec2 uv, float centerGreen, float contrast, float mixAmount){
	vec2 dUV = uv - vec2(FRINGING_OFFSET);
	float d  = length(dUV) / length(vec2(0.5));
	vec2 dir = (d > 0.0) ? (dUV / d) : vec2(1.0, 0.0);

	float shiftPx = FRINGING_BASE_PX
					+ FRINGING_QUAD_COEF * (d * d)
					+ FRINGING_CONTRAST_COEF * contrast;

	// A nearest tap a shift away from the texel centre reads the texel
	// floor(0.5 + shift) further on. Naming that texel keeps the tap on a
	// texel centre, which fp16 coordinates (Mali-400) still hit.
	vec2 shift = dir * shiftPx;
	float r = texture(u_texture, uv + floor(0.5 + shift) * u_srcTexel, NEAREST_BIAS).r;
	float b = texture(u_texture, uv + floor(0.5 - shift) * u_srcTexel, NEAREST_BIAS).b;
	vec3 fringed = vec3(r, centerGreen, b);

	return mix(color, fringed, mixAmount);
}

vec3 applyNoise(vec3 color, vec2 sourcePixel){
	// One grain per target pixel.
	ivec2 coord = ivec2(sourcePixel * u_targetScale) + ivec2(u_noiseOffset);
	coord -= (coord / ivec2(512, 256)) * ivec2(512, 256);
	vec2 grain = texture(u_noise, (vec2(coord) + vec2(0.5)) / vec2(512.0, 256.0)).rg - vec2(0.5);
	float lum      = dot(color, LUMA);
	float n        = mix(grain.r, grain.g, 0.35);
	float k        = smoothstep(BLACK_CUTOFF, BLACK_SOFT, lum);
	float amp      = u_noiseIntensity * mix(0.2, 1.0, 1.0 - lum);
	return color * (n * amp * k);
}

void main(){
	vec2 sourcePixel = v_texcoord * u_srcResolution;
	BlurContrast bc;
	if (u_enableBlur || u_enableFringing || u_enableAperture || u_enableScanlines) {
		bc = applyBlurAndContrast(v_texcoord, sourcePixel);
	} else {
		bc.center = texture(u_texture, v_texcoord, NEAREST_BIAS).rgb;
		bc.blurred = bc.center;
		bc.contrast = 0.0;
	}
	vec3 color = bc.center;

	if (u_enableColorBleed) color += u_colorBleed;

	float edge = smoothstep(0.01, 0.05, bc.contrast);

	if (u_enableBlur) {
		float blurK = mix(0.25, 1.0, 1.0 - edge) * u_blurIntensity;
		color = mix(color, bc.blurred, blurK);
	}

	if (u_enableFringing) {
		float mixK = FRINGING_MIX * edge;
		color = applyFringing(color, v_texcoord, bc.center.g, bc.contrast, mixK);
	}

	if (u_enableScanlines) {
		vec3 s = applyScanlines(color, sourcePixel.y);
		color = mix(s, color, edge);
	}

	if (u_enableAperture) {
		vec3 a = applyApertureMask(color, sourcePixel.x);
		color = mix(a, color, edge);
	}

	if (u_enableGlow) {
		float b = dot(color, LUMA);
		float k = smoothstep(BLACK_CUTOFF, BLACK_SOFT, b);
		color += u_glowColor * b * k;
	}

	if (u_enableNoise) color += applyNoise(color, sourcePixel);

	float lumFinal = dot(color, LUMA);
	float keep     = smoothstep(BLACK_CUTOFF, BLACK_SOFT, lumFinal);
	color *= keep;

outputColor = vec4(color, 1.0);
}
