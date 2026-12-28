#ifdef GX_GPU_CACHED_TARGETS
uniform ivec4 u_target;
#define u_targetOrigin u_target.xy
#else
#define u_targetOrigin ivec2(0)
#endif

#ifndef GX_GPU_FRAMEBUFFER_FETCH_ARM
uniform sampler2D u_destination;
#endif
uniform int u_blendEnable;
uniform int u_blendMode;
uniform int u_checkMaskBit;
uniform int u_setMaskBit;
uniform int u_ditherEnable;
uniform int u_skippedLineParity;
#ifdef GX_GPU_VRAM_ALIAS
uniform int u_logicalYBase;
#endif

ivec2 gxLogicalCoord(ivec2 storageCoord) {
	ivec2 coord = storageCoord + u_targetOrigin;
#ifdef GX_GPU_VRAM_ALIAS
	coord.y += u_logicalYBase;
#endif
	if (coord.y - (coord.y / 2) * 2 == u_skippedLineParity) discard;
	return coord;
}

int capByte(int value) {
	return value > 255 ? 255 : value;
}

int clampColor5(int value) {
	return value < 0 ? 0 : (value > 31 ? 31 : value);
}

ivec3 blendRgb5(ivec3 src5, ivec3 dst5) {
	if (u_blendMode == 0) {
		return ivec3((src5.x + dst5.x) / 2, (src5.y + dst5.y) / 2, (src5.z + dst5.z) / 2);
	}
	if (u_blendMode == 1) {
		return ivec3(clampColor5(src5.x + dst5.x), clampColor5(src5.y + dst5.y), clampColor5(src5.z + dst5.z));
	}
	if (u_blendMode == 2) {
		return ivec3(clampColor5(dst5.x - src5.x), clampColor5(dst5.y - src5.y), clampColor5(dst5.z - src5.z));
	}
	return ivec3(clampColor5(dst5.x + src5.x / 4), clampColor5(dst5.y + src5.y / 4), clampColor5(dst5.z + src5.z / 4));
}

// The dither matrix: 0 to 7 in a 4 x 4 pattern, added to a colour before its low three bits are dropped.
// Bit 2 is x XOR y, bit 1 is y, bit 0 is x / 2 XOR y / 2, each taken at its lowest bit.
int ditherOffset(ivec2 coord) {
	ivec2 upper = coord / 2;
	ivec2 low = coord - upper * 2;
	int sum = upper.x + upper.y;
	return (low.x == low.y ? 0 : 4) + low.y * 2 + sum - (sum / 2) * 2;
}

ivec3 rgb8ToRgb5(ivec3 rgb8, ivec2 logicalCoord) {
	if (u_ditherEnable != 0) {
		int dither = ditherOffset(logicalCoord);
		rgb8 = ivec3(capByte(rgb8.x + dither), capByte(rgb8.y + dither), capByte(rgb8.z + dither));
	}
	return ivec3(rgb8.x / 8, rgb8.y / 8, rgb8.z / 8);
}

vec4 gxWritePixel(ivec3 src5, int mask, bool blendTexel, ivec2 storageCoord) {
#ifdef GX_GPU_HARDWARE_BLEND
	if (blendTexel && u_blendMode == 3) src5 /= 4;
#else
	bool blend = u_blendEnable != 0 && blendTexel;
	if (u_checkMaskBit != 0 || blend) {
#ifdef GX_GPU_FRAMEBUFFER_FETCH_ARM
		vec4 dst = gl_LastFragColorARM;
#elif defined(GX_GPU_CACHED_TARGETS) && defined(GX_GPU_TEXTURE_BARRIER)
		vec4 dst = texture2D(u_destination, (vec2(storageCoord) + vec2(0.5)) / vec2(u_target.zw));
#else
		vec4 dst = texture2D(u_destination, (vec2(storageCoord + u_targetOrigin) + vec2(0.5))
			/ vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS)));
#endif
		if (u_checkMaskBit != 0 && dst.a != 0.0) discard;
		if (blend) src5 = blendRgb5(src5, gxColor5(dst));
	}
#endif
	return vec4(vec3(src5) / 31.0, float(u_setMaskBit != 0 ? 1 : mask));
}
