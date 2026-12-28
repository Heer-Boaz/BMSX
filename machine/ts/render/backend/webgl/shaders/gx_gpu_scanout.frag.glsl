#version 300 es
precision highp float;
precision highp int;

#include "gx_gpu_words.glsl"
#include "gx_gpu_vram_read.glsl"

layout(std140) uniform GxGpuScanoutCircuit {
	uvec4 u_circuit[4];
};
out vec4 outputColor;

void main() {
	uint outputX = uint(gl_FragCoord.x);
	uint outputY = u_circuit[2].z - 1u - uint(gl_FragCoord.y);
#if GX_GPU_INTERLACED_FIELD
	uint field = u_circuit[3].w;
	outputY = field + ((max(outputY, field) - field) & ~1u);
#endif
#if GX_GPU_SCANOUT_LINEAR
	uint sourceX = u_circuit[0].x + outputX - u_circuit[0].z;
#if GX_GPU_INTERLACED_FIELD
	uint sourceY = u_circuit[3].x + ((outputY - u_circuit[2].w) >> 1u) * u_circuit[3].y;
#else
	uint sourceY = u_circuit[3].x + outputY - u_circuit[2].w;
#endif
#else
	uint sourceXNumerator = u_circuit[1].y + (outputX - u_circuit[0].z) * u_circuit[1].w;
	uint sourceX = u_circuit[0].x + ((sourceXNumerator * u_circuit[2].y) >> 18u);
	uint sourceY = u_circuit[0].y
		+ ((((outputY - u_circuit[0].w) * u_circuit[1].x) >> 18u) * u_circuit[2].x)
		+ u_circuit[1].z;
#endif
	uint address = (sourceY * uint(GX_GPU_VRAM_X_ADDRESS_PERIOD) + sourceX) & GX_GPU_VRAM_PHYSICAL_WORD_MASK;
	vec4 pixel = gxVramPixel(ivec2(address % uint(GX_GPU_VRAM_X_ADDRESS_PERIOD), address / uint(GX_GPU_VRAM_X_ADDRESS_PERIOD)));
	ivec3 color5 = gxColor5(pixel);
	vec3 rgb = vec3((color5 << 3) | (color5 >> 2)) * (1.0 / 255.0);
	outputColor = vec4(rgb, max(pixel.a, float(u_circuit[3].z)));
}
