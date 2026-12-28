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
uniform ivec2 u_textureWindowAnd;
uniform ivec2 u_textureWindowOr;
uniform int u_textureMode;
uniform int u_rawTexture;
#ifndef GX_GPU_SHADER_BLEND
uniform int u_blendClass;
#endif
varying vec2 v_uv;
varying vec3 v_color;
varying vec4 v_textureSource;

int wrapPeriod(int value, int period) {
	int wrapped = value - (value / period) * period;
	return wrapped < 0 ? wrapped + period : wrapped;
}

int bitAnd5(int a, int b) {
	int result = 0;
	int bit = 1;
	for (int index = 0; index < 5; index += 1) {
		int aQuotient = a / bit;
		int bQuotient = b / bit;
		int aBit = aQuotient - (aQuotient / 2) * 2;
		int bBit = bQuotient - (bQuotient / 2) * 2;
		result += bit * aBit * bBit;
		bit *= 2;
	}
	return result;
}

int applyTextureWindowAxis(int coord, int andMask, int orMask) {
	int wrapped = wrapPeriod(coord, 256);
	int low = wrapped - (wrapped / 8) * 8;
	return low + (bitAnd5(wrapped / 8, andMask / 8) + orMask / 8) * 8;
}

vec4 rawVramPixel(ivec2 logicalCoord) {
	ivec2 wrapped = ivec2(
		wrapPeriod(logicalCoord.x, GX_GPU_VRAM_X_ADDRESS_PERIOD),
		wrapPeriod(logicalCoord.y, GX_GPU_VRAM_TEXTURE_ROWS));
	return texture2D(
		u_vram,
		(vec2(wrapped) + vec2(0.5))
			/ vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS)));
}

vec4 samplePsxTexture(ivec2 sampleCoord) {
	ivec2 texPageBase = ivec2(v_textureSource.xy);
	ivec2 clutBase = ivec2(v_textureSource.zw);
#ifdef GX_GPU_TEXTURE_MODE
	// Specialized opaque draws have no texture window and a fixed format.
	ivec2 windowed = ivec2(wrapPeriod(sampleCoord.x, 256), wrapPeriod(sampleCoord.y, 256));
	const int mode = GX_GPU_TEXTURE_MODE;
#else
	ivec2 windowed = ivec2(
		applyTextureWindowAxis(sampleCoord.x, u_textureWindowAnd.x, u_textureWindowOr.x),
		applyTextureWindowAxis(sampleCoord.y, u_textureWindowAnd.y, u_textureWindowOr.y)
	);
	int mode = u_textureMode;
#endif
	if (mode == 0) {
		ivec2 bytes = gxRgb5WordBytes(rawVramPixel(texPageBase + ivec2(windowed.x / 4, windowed.y)));
		int subpixel = windowed.x - (windowed.x / 4) * 4;
		int selected = subpixel < 2 ? bytes.x : bytes.y;
		int index = subpixel == 1 || subpixel == 3 ? selected / 16 : selected - (selected / 16) * 16;
		return rawVramPixel(clutBase + ivec2(index, 0));
	}
	if (mode == 1) {
		ivec2 bytes = gxRgb5WordBytes(rawVramPixel(texPageBase + ivec2(windowed.x / 2, windowed.y)));
		int index = windowed.x - (windowed.x / 2) * 2 == 0 ? bytes.x : bytes.y;
		return rawVramPixel(clutBase + ivec2(index, 0));
	}
	return rawVramPixel(texPageBase + windowed);
}

ivec3 modulatedTextureRgb5(ivec3 texture5, ivec3 vertex8, ivec2 logicalCoord) {
	ivec3 preDither = ivec3(texture5.x * (vertex8.x / 16) + texture5.x * (vertex8.x - (vertex8.x / 16) * 16) / 16, texture5.y * (vertex8.y / 16) + texture5.y * (vertex8.y - (vertex8.y / 16) * 16) / 16, texture5.z * (vertex8.z / 16) + texture5.z * (vertex8.z - (vertex8.z / 16) * 16) / 16);
	if (u_ditherEnable != 0) {
		preDither += ivec3(ditherOffset(logicalCoord));
	}
	return ivec3(
		clampColor5(preDither.x / 8),
		clampColor5(preDither.y / 8),
		clampColor5(preDither.z / 8)
	);
}

void main() {
	ivec2 storageCoord = ivec2(gl_FragCoord.xy);
	ivec2 logicalCoord = gxLogicalCoord(storageCoord);
	vec4 sampled = samplePsxTexture(ivec2(floor(v_uv)));
	// Zero is transparent. Masked black is a visible texel.
	if (all(equal(sampled, vec4(0.0)))) discard;
#if defined(GX_GPU_RAW_OPAQUE_TEXTURE) || defined(GX_GPU_ZERO_GAIN_OPAQUE_TEXTURE)
#ifdef GX_GPU_ZERO_GAIN_OPAQUE_TEXTURE
	sampled.rgb = vec3(0.0);
#endif
	sampled.a = max(sampled.a, float(u_setMaskBit));
	gl_FragColor = sampled;
#else
	int mask = int(sampled.a);
#ifndef GX_GPU_SHADER_BLEND
	if (u_blendClass != 0 && u_blendClass != mask + 1) discard;
#endif
	ivec3 src5 = gxColor5(sampled);
	if (u_rawTexture == 0) {
		src5 = modulatedTextureRgb5(src5, ivec3(v_color), logicalCoord);
	}
	gl_FragColor = gxWritePixel(src5, mask, mask != 0, storageCoord);
#endif
}
