#ifdef GX_GPU_FRAMEBUFFER_FETCH_ARM
#extension GL_ARM_shader_framebuffer_fetch : require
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

#ifndef GX_GPU_FIXED_COLOR_PLANE
#define GX_GPU_FIXED_COLOR_PLANE 0
#endif

uniform sampler2D u_vram;
uniform ivec2 u_textureWindowAnd;
uniform ivec2 u_textureWindowOr;
uniform int u_textureMode;
uniform int u_rawTexture;
#ifdef GX_GPU_HARDWARE_BLEND
uniform int u_blendClass;
#endif
#ifndef GX_GPU_INTEGER_UV
varying vec4 v_uvPlaneBase;
varying vec4 v_uvPlaneStepX;
varying vec4 v_uvPlaneStepY;
#endif
#if !GX_GPU_FIXED_COLOR_PLANE
varying vec4 v_textureSource;
#ifdef GX_GPU_INTEGER_UV
varying vec2 v_rectangleUv;
#endif
#endif
#if GX_GPU_FIXED_COLOR_PLANE
varying vec4 v_colorPlane[5];
#else
varying vec3 v_color;
#endif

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

ivec2 fixedUv(ivec2 logicalCoord) {
#ifdef GX_GPU_INTEGER_UV
	ivec2 uv = ivec2(floor(v_rectangleUv));
	return ivec2(wrapPeriod(uv.x, 256), wrapPeriod(uv.y, 256));
#else
	return ivec2(gxAttributeByte(v_uvPlaneBase.xz, v_uvPlaneStepX.xz, v_uvPlaneStepY.xz, logicalCoord),
		gxAttributeByte(v_uvPlaneBase.yw, v_uvPlaneStepX.yw, v_uvPlaneStepY.yw, logicalCoord));
#endif
}

vec4 samplePsxTexture(ivec2 sampleCoord) {
	#if GX_GPU_FIXED_COLOR_PLANE
	ivec2 sourceWords = ivec2(v_colorPlane[4].zw);
	ivec2 high = ivec2(sourceWords.x < 0 ? 0 : 1, sourceWords.y < 0 ? 0 : 1);
	ivec2 low = ivec2(sourceWords.x < 0 ? sourceWords.x + 2048 : sourceWords.x,
		sourceWords.y < 0 ? sourceWords.y + 2048 : sourceWords.y);
	ivec2 texPageBase = ivec2((low.x - (low.x / 16) * 16) * 64,
		((low.x / 16) - (low.x / 128) * 8) * 256);
	ivec2 clutBase = ivec2((low.x / 128 + high.x * 16 + high.y * 32) * 16, low.y);
	#else
	ivec2 texPageBase = ivec2(v_textureSource.xy);
	ivec2 clutBase = ivec2(v_textureSource.zw);
	#endif
#ifdef GX_GPU_TEXTURE_MODE
	// Specialized opaque draws have no texture window and a fixed format.
	ivec2 windowed = sampleCoord;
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

#if GX_GPU_FIXED_COLOR_PLANE
ivec3 fixedColor8(ivec2 logicalCoord) {
	return gxColorPlaneBytes(v_colorPlane[0], v_colorPlane[1], v_colorPlane[2],
		v_colorPlane[3], v_colorPlane[4], logicalCoord);
}
#endif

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
	vec4 sampled = samplePsxTexture(fixedUv(logicalCoord));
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
#ifdef GX_GPU_HARDWARE_BLEND
	if (mask != u_blendClass) discard;
#endif
	ivec3 src5 = gxColor5(sampled);
	if (u_rawTexture == 0) {
#if GX_GPU_FIXED_COLOR_PLANE
		src5 = modulatedTextureRgb5(src5, fixedColor8(logicalCoord), logicalCoord);
#else
		src5 = modulatedTextureRgb5(src5, ivec3(v_color), logicalCoord);
#endif
	}
	gl_FragColor = gxWritePixel(src5, mask, mask != 0, storageCoord);
#endif
}
