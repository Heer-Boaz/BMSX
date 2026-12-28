#version 300 es
precision highp float;
precision highp int;

#include "gx_gpu_words.glsl"

uniform ivec2 u_control; // E6 mask bits, skipped line parity
uniform highp sampler2D u_vram;
#if GX_GPU_SHADER_BLEND || GX_GPU_LINE
uniform ivec2 u_origin;
#endif
#if GX_GPU_SPLIT
uniform int u_blendClass;
#endif
#if GX_GPU_LINE
flat in ivec4 v_line;
flat in ivec3 v_color;
flat in ivec3 v_slope;
#else
in vec3 v_color;
#endif
out vec4 outputColor;

#if GX_GPU_TEXTURED
uniform ivec4 u_textureWindow;
in vec2 v_uv;
flat in ivec4 v_textureSource;

vec4 sampleTexture() {
	const ivec2 mask = ivec2(GX_GPU_VRAM_X_ADDRESS_PERIOD - 1, GX_GPU_VRAM_TEXTURE_ROWS - 1);
	ivec2 uv = (ivec2(floor(v_uv)) & u_textureWindow.xy) | u_textureWindow.zw;
#if GX_GPU_TEXTURE_MODE == 2
	return texelFetch(u_vram, (v_textureSource.xy + uv) & mask, 0);
#else
	const int shift = 2 - GX_GPU_TEXTURE_MODE;
	const int bits = 16 >> shift;
	ivec2 address = v_textureSource.xy + ivec2(uv.x >> shift, uv.y);
	int word = gxWord(texelFetch(u_vram, address & mask, 0));
	int index = (word >> ((uv.x & ((1 << shift) - 1)) * bits)) & ((1 << bits) - 1);
	return texelFetch(u_vram, (v_textureSource.zw + ivec2(index, 0)) & mask, 0);
#endif
}
#endif

ivec3 rgb8ToRgb5(ivec3 color, ivec2 coord) {
#if GX_GPU_DITHER
	int xy = coord.x ^ coord.y;
	color += ((xy & 1) << 2) + ((xy >> 1) & 1) + ((coord.y & 1) << 1);
#endif
	return min(color >> 3, ivec3(31));
}

void main() {
	// VFB origins and the installed row period are 4-pixel aligned.
	ivec2 coord = ivec2(gl_FragCoord.xy);
#if GX_GPU_INTERLACED
	if ((coord.y & 1) == u_control.y) discard;
#endif
	float mask = float(u_control.x & 1);
#if GX_GPU_TEXTURED
	vec4 pixel = sampleTexture();
	if (all(equal(pixel, vec4(0.0)))) discard;
#if GX_GPU_SPLIT
	if (pixel.a != float(u_blendClass)) discard;
#endif
	mask = max(mask, pixel.a);
#if GX_GPU_RAW_TEXTURE && !GX_GPU_SHADER_BLEND && !GX_GPU_QUARTER
	outputColor = vec4(pixel.rgb, mask);
#else
	bool blendTexel = pixel.a != 0.0;
	ivec3 src = gxColor5(pixel);
#if !GX_GPU_RAW_TEXTURE
	src = rgb8ToRgb5((src * ivec3(v_color)) >> 4, coord);
#endif
#endif
#else
	bool blendTexel = true;
#if GX_GPU_LINE
	// A signed edge comparison is the DDA minor-axis division inverted:
	// accept the positive half-pixel tie (Y advances; X holds).
	ivec2 p = coord + u_origin - v_line.xy;
	ivec2 extent = abs(v_line.zw);
	if (v_line.w < 0) p.y = -p.y;
	if (extent.x + extent.y == 0) extent.y = 1;
	int steps = max(extent.x, extent.y);
	int edge = 2 * (extent.x * p.y - extent.y * p.x);
	if (edge <= -steps || edge > steps) discard;
	int k = extent.x > extent.y ? p.x : p.y;
	ivec3 src = rgb8ToRgb5(v_color + ((k * v_slope + 2048) >> 12), coord);
#else
	ivec3 src = rgb8ToRgb5(ivec3(v_color), coord);
#endif
#endif

#if !GX_GPU_RAW_TEXTURE || GX_GPU_SHADER_BLEND || GX_GPU_QUARTER
#if GX_GPU_SHADER_BLEND
	// WebGL has no framebuffer fetch. The group has materialized precisely
	// these destination cells in the immutable base for the half sum.
	bool checkMask = (u_control.x & 2) != 0;
	if (checkMask || blendTexel) {
		vec4 dst = texelFetch(u_vram, (coord + u_origin) & ivec2(GX_GPU_VRAM_X_ADDRESS_PERIOD - 1, GX_GPU_VRAM_TEXTURE_ROWS - 1), 0);
		if (checkMask && dst.a != 0.0) discard;
		if (blendTexel) src = (src + gxColor5(dst)) >> 1;
	}
#elif GX_GPU_QUARTER
	if (blendTexel) src >>= 2;
#endif
	outputColor = vec4(vec3(src) * (1.0 / 31.0), mask);
#endif
}
