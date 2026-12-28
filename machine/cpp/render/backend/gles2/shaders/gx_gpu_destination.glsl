uniform ivec4 u_target;
#define u_targetOrigin u_target.xy

#ifdef GX_GPU_SHADER_BLEND
#if !defined(GX_GPU_FRAMEBUFFER_FETCH_ARM) && !defined(GX_GPU_FRAMEBUFFER_FETCH_EXT)
uniform sampler2D u_destination;
#endif
uniform int u_checkMaskBit;
#else
uniform int u_quarterForeground;
#endif
uniform int u_setMaskBit;
uniform int u_ditherEnable;
uniform int u_skippedLineParity;

ivec2 gxLogicalCoord(ivec2 storageCoord) {
	// Both VRAM heights are multiples of the parity and dither periods.
	ivec2 coord = storageCoord + u_targetOrigin;
	if (coord.y - (coord.y / 2) * 2 == u_skippedLineParity) discard;
	return coord;
}

int capByte(int value) {
	return value > 255 ? 255 : value;
}

int clampColor5(int value) {
	return value < 0 ? 0 : (value > 31 ? 31 : value);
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
#ifdef GX_GPU_SHADER_BLEND
	// Only the checked or non-Mali half-sum needs the previous pixel.
	if (u_checkMaskBit != 0 || blendTexel) {
#ifdef GX_GPU_FRAMEBUFFER_FETCH_ARM
		vec4 dst = gl_LastFragColorARM;
#elif defined(GX_GPU_FRAMEBUFFER_FETCH_EXT)
		vec4 dst = gl_LastFragData[0];
#elif defined(GX_GPU_TEXTURE_BARRIER)
		vec4 dst = texture2D(u_destination, (vec2(storageCoord) + vec2(0.5)) / vec2(u_target.zw));
#else
		vec4 dst = texture2D(u_destination, (vec2(storageCoord + u_targetOrigin) + vec2(0.5))
			/ vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS)));
#endif
		if (u_checkMaskBit != 0 && dst.a != 0.0) discard;
		if (blendTexel) src5 = (src5 + gxColor5(dst)) / 2;
	}
#else
	if (blendTexel && u_quarterForeground != 0) src5 /= 4;
#endif
	return vec4(vec3(src5) / 31.0, float(u_setMaskBit != 0 ? 1 : mask));
}
