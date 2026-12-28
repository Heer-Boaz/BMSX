#version 300 es
precision highp float;
precision highp int;

#include "gx_gpu_words.glsl"
#include "gx_gpu_vram_read.glsl"

uniform ivec4 u_readback; // physical source origin and wrap masks
out vec4 outputColor;

void main() {
	ivec2 coord = u_readback.xy + ivec2(gl_FragCoord.xy) * ivec2(2, 1);
	int lo = gxWord(gxVramPixel(coord & u_readback.zw));
	int hi = gxWord(gxVramPixel((coord + ivec2(1, 0)) & u_readback.zw));
	outputColor = vec4(lo & 255, lo >> 8, hi & 255, hi >> 8) * (1.0 / 255.0);
}
