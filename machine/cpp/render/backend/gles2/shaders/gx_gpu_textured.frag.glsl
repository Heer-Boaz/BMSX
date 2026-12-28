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
varying vec2 v_uv;
varying vec3 v_color;
varying vec4 v_textureSource;

vec2 windowedTexel() {
	vec2 texel = floor(fract(v_uv) * u_textureWindow.xy);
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

vec4 samplePsxTexture() {
	const vec2 texelSize = 1.0 / vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS));
	vec2 texel = windowedTexel();
#if GX_GPU_TEXTURE_MODE == 2
	return texture2D(u_vram, v_textureSource.xy + texel * texelSize);
#else
	float wordX = floor(texel.x * (GX_GPU_TEXTURE_MODE == 0 ? 0.25 : 0.5));
	vec4 word = texture2D(u_vram, v_textureSource.xy + vec2(wordX, texel.y) * texelSize);
	ivec2 bytes = gxRgb5WordBytes(word);
#if GX_GPU_TEXTURE_MODE == 0
	float lane = texel.x - wordX * 4.0;
	int packedByte = lane < 2.0 ? bytes.x : bytes.y;
	int high = packedByte / 16;
	int index = fract(lane * 0.5) == 0.0 ? packedByte - high * 16 : high;
#else
	int index = texel.x == wordX * 2.0 ? bytes.x : bytes.y;
#endif
	return texture2D(u_vram, v_textureSource.zw + vec2(float(index) * texelSize.x, 0.0));
#endif
}

ivec3 modulatedTextureRgb5(ivec3 texture5, ivec3 vertex8, ivec2 logicalCoord) {
#ifdef GL_FRAGMENT_PRECISION_HIGH
	ivec3 rgb8 = (texture5 * vertex8) / 16;
#else
	// GLES2 mediump need only retain 10 bits. Evaluate the same product
	// one nibble at a time: both partial products fit in nine bits.
	ivec3 high = vertex8 / 16;
	ivec3 rgb8 = texture5 * high + (texture5 * (vertex8 - high * 16)) / 16;
#endif
	return rgb8ToRgb5(rgb8, logicalCoord);
}

void main() {
	ivec2 storageCoord = ivec2(gl_FragCoord.xy);
	ivec2 logicalCoord = gxLogicalCoord(storageCoord);
	vec4 sampled = samplePsxTexture();
	// Zero is transparent. Masked black is a visible texel.
	if (all(equal(sampled, vec4(0.0)))) discard;
	int mask = int(sampled.a);
#if GX_GPU_SPLIT
	if (mask != u_blendClass) discard;
#endif
#if GX_GPU_RAW_TEXTURE && !GX_GPU_SHADER_BLEND && !GX_GPU_QUARTER
	sampled.a = max(sampled.a, float(u_setMaskBit));
	gl_FragColor = sampled;
#else
	ivec3 src5 = gxColor5(sampled);
#if !GX_GPU_RAW_TEXTURE
	src5 = modulatedTextureRgb5(src5, ivec3(v_color), logicalCoord);
#endif
	gl_FragColor = gxWritePixel(src5, mask, mask != 0, storageCoord);
#endif
}
