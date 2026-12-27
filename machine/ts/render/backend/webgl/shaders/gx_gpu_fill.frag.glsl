#version 300 es
precision highp float;
precision highp int;

#ifndef GX_GPU_FIXED_COLOR_PLANE
#define GX_GPU_FIXED_COLOR_PLANE 0
#endif

uniform sampler2D u_vram;
uniform uint u_blendEnable;
uniform uint u_blendMode;
uniform uint u_checkMaskBit;
uniform uint u_setMaskBit;
uniform uint u_ditherEnable;
uniform uint u_skippedLineParity;
uniform uint u_destinationYBase;
#if GX_GPU_FIXED_COLOR_PLANE
flat in uvec3 v_colorPlaneBase;
flat in uvec3 v_colorPlaneStepX;
flat in uvec3 v_colorPlaneStepY;
#else
in vec4 v_color;
#endif
out vec4 outputColor;

uint rawStorageVramWord(ivec2 storageCoord) {
	vec4 rawPixel = texelFetch(u_vram, storageCoord & ivec2(GX_GPU_VRAM_X_ADDRESS_PERIOD - 1, GX_GPU_VRAM_TEXTURE_ROW_MASK), 0);
	uvec2 bytes = uvec2(rawPixel.rg * 255.0 + 0.5);
	return bytes.x | (bytes.y << 8u);
}

uvec3 decodeRgb555To5(uint word) {
	return uvec3(word & 0x1fu, (word >> 5u) & 0x1fu, (word >> 10u) & 0x1fu);
}

uvec3 blendRgb5(uvec3 src5, uvec3 dst5) {
	switch (u_blendMode) {
		case 0u: return (src5 + dst5) >> uvec3(1u);
		case 1u: return min(src5 + dst5, uvec3(31u));
		case 2u: return uvec3(max(ivec3(dst5) - ivec3(src5), ivec3(0)));
		default: return min(dst5 + (src5 >> uvec3(2u)), uvec3(31u));
	}
}

// The dither matrix: 0 to 7 in a 4 x 4 pattern, added to a colour before its low three bits are dropped.
uint ditherOffset(ivec2 coord) {
	uint both = uint(coord.x ^ coord.y);
	return ((both & 1u) << 2u) | ((uint(coord.y) & 1u) << 1u) | ((both >> 1u) & 1u);
}

uvec3 rgb8ToRgb5(uvec3 rgb8, ivec2 logicalCoord) {
	if (u_ditherEnable != 0u) {
		rgb8 = min(rgb8 + uvec3(ditherOffset(logicalCoord)), uvec3(255u));
	}
	return rgb8 >> uvec3(3u);
}

vec4 encodeRgb555(uvec3 color5, uint outputMaskBit) {
	uint word = color5.r | (color5.g << 5u) | (color5.b << 10u) | (outputMaskBit << 15u);
	return vec4(float(word & 0xffu) / 255.0, float(word >> 8u) / 255.0, 0.0, 1.0);
}

void main() {
	ivec2 storageCoord = ivec2(gl_FragCoord.xy);
	ivec2 logicalCoord = storageCoord + ivec2(0, int(u_destinationYBase));
	if (uint(logicalCoord.y & 1) == u_skippedLineParity) {
		discard;
	}
#if GX_GPU_FIXED_COLOR_PLANE
	uvec3 colorAccumulator = v_colorPlaneBase + v_colorPlaneStepX * uint(logicalCoord.x) + v_colorPlaneStepY * uint(logicalCoord.y);
	uvec3 src5 = rgb8ToRgb5((colorAccumulator >> uvec3(12u)) & uvec3(0xffu), logicalCoord);
#else
	uvec3 src5 = rgb8ToRgb5(uvec3(v_color.rgb), logicalCoord);
#endif
	if (u_checkMaskBit != 0u || u_blendEnable != 0u) {
		uint dstWord = rawStorageVramWord(storageCoord);
		if (u_checkMaskBit != 0u && (dstWord & 0x8000u) != 0u) {
			discard;
		}
		if (u_blendEnable != 0u) {
			src5 = blendRgb5(src5, decodeRgb555To5(dstWord));
		}
	}
	outputColor = encodeRgb555(src5, u_setMaskBit);
}
