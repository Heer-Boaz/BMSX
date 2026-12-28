#ifdef GX_GPU_FRAMEBUFFER_FETCH_ARM
#extension GL_ARM_shader_framebuffer_fetch : require
#elif defined(GX_GPU_FRAMEBUFFER_FETCH_EXT)
#extension GL_EXT_shader_framebuffer_fetch : require
#endif

#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
precision highp int;
#else
precision mediump float;
precision mediump int;
#endif

#include "gx_gpu_words.glsl"
#include "gx_gpu_destination.glsl"

uniform sampler2D u_vram;
uniform mediump vec4 u_textureWindow;
#if GX_GPU_WINDOW_HOLES
uniform vec4 u_windowHolesX;
uniform vec4 u_windowHolesY;
#endif
#if GX_GPU_SPLIT
uniform int u_blendClass;
#endif
#if GX_GPU_PLANES
#include "gx_gpu_plane.glsl"
#else
varying vec2 v_uv;
varying vec3 v_color;
#endif
varying vec4 v_textureSource;

vec2 windowedTexel(ivec2 coord) {
#if GX_GPU_PLANES
	vec2 texel = mod(gxPolygonTexel(coord), u_textureWindow.xy);
#else
	vec2 texel = floor(fract(v_uv) * u_textureWindow.xy);
#endif
#if GX_GPU_WINDOW_HOLES
	// E2 can also clear non-contiguous bits. The top bit defines the
	// period and the three low bits always pass, leaving four candidates.
	const vec4 scale = vec4(1.0 / 16.0, 1.0 / 32.0, 1.0 / 64.0, 1.0 / 128.0);
	vec4 bitsX = step(vec4(0.5), fract(texel.x * scale));
	vec4 bitsY = step(vec4(0.5), fract(texel.y * scale));
	texel -= vec2(dot(bitsX, u_windowHolesX), dot(bitsY, u_windowHolesY));
#endif
	return texel;
}

vec4 samplePsxTexture(ivec2 coord) {
	const vec2 texelSize = 1.0 / vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS));
	vec2 texel = windowedTexel(coord);
#if GX_GPU_TEXTURE_MODE == 2
	return texture2D(u_vram, v_textureSource.xy + texel * texelSize);
#else
	float wordX = texel.x * (GX_GPU_TEXTURE_MODE == 0 ? 0.25 : 0.5);
	vec4 word = texture2D(u_vram, v_textureSource.xy + vec2(floor(wordX), texel.y) * texelSize);
	vec2 bytes = gxRgb5WordBytes(word);
#if GX_GPU_TEXTURE_MODE == 0
	float nibbles = (fract(wordX) < 0.5 ? bytes.x : bytes.y) * (1.0 / 16.0);
	float index = fract(texel.x * 0.5) == 0.0 ? fract(nibbles) * 16.0 : floor(nibbles);
#else
	float index = fract(wordX) == 0.0 ? bytes.x : bytes.y;
#endif
	return texture2D(u_vram, v_textureSource.zw + vec2(index * texelSize.x, 0.0));
#endif
}

vec3 modulatedTextureRgb5(vec3 texture5, vec3 vertex8, ivec2 logicalCoord) {
	vec3 gain = vertex8 * (1.0 / 16.0);
#ifdef GL_FRAGMENT_PRECISION_HIGH
	// Final RGB5 truncation also drops the fractional part of the product.
	vec3 rgb8 = texture5 * gain;
#else
	// The full product exceeds mediump's ten bits. Truncate the low
	// nibble product before adding, so it cannot round the next byte up.
	vec3 rgb8 = texture5 * floor(gain) + floor(texture5 * fract(gain));
#endif
	return rgb8ToRgb5(rgb8, logicalCoord);
}

void main() {
	ivec2 storageCoord = ivec2(gl_FragCoord.xy);
	ivec2 logicalCoord = gxLogicalCoord(storageCoord);
	vec4 sampled = samplePsxTexture(logicalCoord);
	// Zero is transparent. Masked black is a visible texel.
	if (all(equal(sampled, vec4(0.0)))) discard;
#if GX_GPU_SPLIT
	if (sampled.a != float(u_blendClass)) discard;
#endif
#if GX_GPU_RAW_TEXTURE && !GX_GPU_SHADER_BLEND && !GX_GPU_QUARTER
	sampled.a = max(sampled.a, float(u_setMaskBit));
	gl_FragColor = sampled;
#else
	vec3 src5 = gxColor5(sampled);
#if !GX_GPU_RAW_TEXTURE
#if GX_GPU_PLANES == 3
	src5 = modulatedTextureRgb5(src5, gxPolygonColor(logicalCoord), logicalCoord);
#else
	src5 = modulatedTextureRgb5(src5, v_color, logicalCoord);
#endif
#endif
	gl_FragColor = gxWritePixel(src5, sampled.a, sampled.a != 0.0, storageCoord);
#endif
}
