uniform ivec4 u_target;
#define u_targetOrigin u_target.xy

uniform ivec4 u_control;
#define u_setMaskBit u_control.x
#define u_checkMaskBit u_control.y
#define u_skippedLineParity u_control.z
#if GX_GPU_SHADER_BLEND && !defined(GX_GPU_FRAMEBUFFER_FETCH_ARM) && !defined(GX_GPU_FRAMEBUFFER_FETCH_EXT)
uniform sampler2D u_destination;
#endif

ivec2 gxLogicalCoord(ivec2 storageCoord) {
	// Both VRAM heights are multiples of the parity and dither periods.
	ivec2 coord = storageCoord + u_targetOrigin;
#if GX_GPU_PLANES
	coord.y += u_control.w;
#endif
#if GX_GPU_INTERLACED
	if (coord.y - (coord.y / 2) * 2 == u_skippedLineParity) discard;
#endif
	return coord;
}

vec3 rgb8ToRgb5(vec3 rgb8, ivec2 logicalCoord) {
#if GX_GPU_DITHER
	// The GX 4x4 matrix factors into the two low bits of X and Y.
	vec4 bits = step(vec4(0.5), fract(vec2(logicalCoord).xyxy * vec4(0.5, 0.5, 0.25, 0.25)));
	float offset = dot(abs(bits.xz - bits.yw), vec2(4.0, 1.0)) + 2.0 * bits.y;
	rgb8 += vec3(offset);
#endif
	return min(floor(rgb8 * (1.0 / 8.0)), vec3(31.0));
}

vec4 gxWritePixel(vec3 src5, float mask, bool blendTexel, ivec2 storageCoord) {
#if GX_GPU_SHADER_BLEND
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
		if (blendTexel) src5 = floor((src5 + gxColor5(dst)) * 0.5);
	}
#elif GX_GPU_QUARTER
	if (blendTexel) src5 = floor(src5 * 0.25);
#endif
	return vec4(src5 / 31.0, max(mask, float(u_setMaskBit)));
}
