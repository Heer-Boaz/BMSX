#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
precision highp int;
#else
precision mediump float;
precision mediump int;
#endif

#include "gx_gpu_words.glsl"

uniform sampler2D u_vram;
uniform ivec4 u_circuit[4];
uniform ivec4 u_interlace;

#ifdef GX_GPU_CACHED_TARGETS
uniform sampler2D u_cachedVram0;
uniform sampler2D u_cachedVram1;
uniform ivec4 u_cachedRect0;
uniform ivec4 u_cachedRect1;
#endif

ivec2 scanoutWordAt(ivec2 coord) {
#ifdef GX_GPU_CACHED_TARGETS
	// Coverage lookup must use the same edge addressing as the word sampler.
	coord = ivec2(coord.x < 0 ? 0 : (coord.x >= GX_GPU_VRAM_X_ADDRESS_PERIOD ? GX_GPU_VRAM_X_ADDRESS_PERIOD - 1 : coord.x),
		coord.y < 0 ? 0 : (coord.y >= GX_GPU_VRAM_TEXTURE_ROWS ? GX_GPU_VRAM_TEXTURE_ROWS - 1 : coord.y));
	if (coord.x >= u_cachedRect0.x && coord.y >= u_cachedRect0.y
		&& coord.x < u_cachedRect0.x + u_cachedRect0.z && coord.y < u_cachedRect0.y + u_cachedRect0.w)
		return gxTargetWordBytes(texture2D(u_cachedVram0, (vec2(coord - u_cachedRect0.xy) + vec2(0.5)) / vec2(u_cachedRect0.zw)));
	if (coord.x >= u_cachedRect1.x && coord.y >= u_cachedRect1.y
		&& coord.x < u_cachedRect1.x + u_cachedRect1.z && coord.y < u_cachedRect1.y + u_cachedRect1.w)
		return gxTargetWordBytes(texture2D(u_cachedVram1, (vec2(coord - u_cachedRect1.xy) + vec2(0.5)) / vec2(u_cachedRect1.zw)));
#endif
	return gxWordBytes(texture2D(u_vram, (vec2(coord) + vec2(0.5))
		/ vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS))));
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
	return rgb555Pixel(scanoutWordAt(ivec2(column, row)));

#else
	int sourceXNumerator = u_circuit[1].y + (outputX - u_circuit[0].z) * u_circuit[1].w;
	int sourceX = u_circuit[0].x + (sourceXNumerator * u_circuit[2].y) / 262144;
	int sourceY = u_circuit[0].y
		+ (((outputY - u_circuit[0].w) * u_circuit[1].x) / 262144) * u_circuit[2].x
		+ u_circuit[1].z;
	int row = sourceY + sourceX / GX_GPU_VRAM_X_ADDRESS_PERIOD;
	return rgb555Pixel(scanoutWordAt(ivec2(
		sourceX - (sourceX / GX_GPU_VRAM_X_ADDRESS_PERIOD) * GX_GPU_VRAM_X_ADDRESS_PERIOD,
		row - (row / GX_GPU_VRAM_TEXTURE_ROWS) * GX_GPU_VRAM_TEXTURE_ROWS)));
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
#if defined(GX_GPU_INTERLACED_WEAVE)
	int outputY = u_interlace.y - 1 - int(gl_FragCoord.y);
	int field = outputY - (outputY / 2) * 2;
	int fieldLine = outputY / 2;
	int fieldHeight = field == 0 ? u_interlace.x : u_interlace.w;
	int fieldOffset = field == 0 ? 0 : u_interlace.x;
	int storedY = fieldOffset + fieldHeight - 1 - fieldLine;
	gl_FragColor = texture2D(u_vram, vec2(gl_FragCoord.x / float(u_interlace.z), (float(storedY) + 0.5) / float(u_interlace.y)));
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
