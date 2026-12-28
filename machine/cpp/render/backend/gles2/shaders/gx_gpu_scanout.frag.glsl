#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
precision highp int;
#else
precision mediump float;
precision mediump int;
#endif

#include "gx_gpu_words.glsl"
#include "gx_gpu_vram_read.glsl"

uniform ivec4 u_circuit[4];
uniform ivec4 u_interlace;

ivec4 scanoutPixel(ivec2 coord) {
#ifdef GX_GPU_CACHED_TARGETS
	// Select the same region as the clamped base sampler.
	coord = ivec2(coord.x < 0 ? 0 : (coord.x >= GX_GPU_VRAM_X_ADDRESS_PERIOD ? GX_GPU_VRAM_X_ADDRESS_PERIOD - 1 : coord.x),
		coord.y < 0 ? 0 : (coord.y >= GX_GPU_VRAM_TEXTURE_ROWS ? GX_GPU_VRAM_TEXTURE_ROWS - 1 : coord.y));
#endif
	vec4 pixel = gxVramPixel(coord);
	ivec3 color5 = gxColor5(pixel);
	return ivec4(color5 * 8 + color5 / 4, int(pixel.a) * 128);
}

ivec4 circuitPixel(int outputX, int outputY) {
#if defined(GX_GPU_SCANOUT_LINEAR)
	int x = outputX - u_circuit[0].z;
#if defined(GX_GPU_INTERLACED_FIELD)
	int line = ((outputY - u_circuit[2].w) / 2) * u_circuit[3].y;
#else
	int line = outputY - u_circuit[2].w;
#endif
	int column = u_circuit[3].z + x;
	int row = u_circuit[3].w + line + column / GX_GPU_VRAM_X_ADDRESS_PERIOD;
	column -= (column / GX_GPU_VRAM_X_ADDRESS_PERIOD) * GX_GPU_VRAM_X_ADDRESS_PERIOD;
	row -= (row / GX_GPU_VRAM_TEXTURE_ROWS) * GX_GPU_VRAM_TEXTURE_ROWS;
	return scanoutPixel(ivec2(column, row));

#else
	int sourceXNumerator = u_circuit[1].y + (outputX - u_circuit[0].z) * u_circuit[1].w;
	int sourceX = u_circuit[0].x + (sourceXNumerator * u_circuit[2].y) / 262144;
	int sourceY = u_circuit[0].y
		+ (((outputY - u_circuit[0].w) * u_circuit[1].x) / 262144) * u_circuit[2].x
		+ u_circuit[1].z;
	int row = sourceY + sourceX / GX_GPU_VRAM_X_ADDRESS_PERIOD;
	return scanoutPixel(ivec2(
		sourceX - (sourceX / GX_GPU_VRAM_X_ADDRESS_PERIOD) * GX_GPU_VRAM_X_ADDRESS_PERIOD,
		row - (row / GX_GPU_VRAM_TEXTURE_ROWS) * GX_GPU_VRAM_TEXTURE_ROWS));
#endif
}

vec4 outputPixel(int outputX, int outputY) {
	ivec4 pixel = circuitPixel(outputX, outputY);
#if defined(GX_GPU_SCANOUT_DOUBLE_ALPHA)
	pixel.a = pixel.a * 2 > 255 ? 255 : pixel.a * 2;
#endif
	return vec4(pixel) / 255.0;
}

void main() {
#if defined(GX_GPU_INTERLACED_FIELD_SHOW)
	// u_interlace: stored row of the first field line, output height, width, field.
	int outputY = u_interlace.y - 1 - int(gl_FragCoord.y);
	int fieldLine = outputY < u_interlace.w ? 0 : (outputY - u_interlace.w) / 2;
	gl_FragColor = texture2D(u_vram, vec2(gl_FragCoord.x / float(u_interlace.z), (float(u_interlace.x - fieldLine) + 0.5) / float(u_interlace.y)));
#elif defined(GX_GPU_INTERLACED_FIELD)
	int storageY = int(gl_FragCoord.y);
	int localStorageY = storageY - u_interlace.w;
	int fieldLine = u_interlace.x - 1 - localStorageY;
	int outputY = u_interlace.z + fieldLine * 2;
	gl_FragColor = outputPixel(int(gl_FragCoord.x), outputY);
#else
	int outputY = u_circuit[2].z - 1 - int(gl_FragCoord.y);
	gl_FragColor = outputPixel(int(gl_FragCoord.x), outputY);
#endif
}
