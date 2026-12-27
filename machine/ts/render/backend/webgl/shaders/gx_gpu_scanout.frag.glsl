#version 300 es
precision highp float;
precision highp int;

out vec4 outputColor;

uniform sampler2D u_vram;
uniform uvec4 u_interlace;

// The program that shows a stored field reads no circuit: a std140 block is in use even when nothing reads it.
#if !defined(GX_GPU_INTERLACED_FIELD_SHOW)
layout(std140) uniform GxGpuScanoutCircuit {
	uvec4 u_circuit[4];
};

uint rawWordAtAddress(uint address) {
	uint wrappedAddress = address & GX_GPU_VRAM_PHYSICAL_WORD_MASK;
	ivec2 logicalCoord = ivec2(
		int(wrappedAddress % uint(GX_GPU_VRAM_X_ADDRESS_PERIOD)),
		int(wrappedAddress / uint(GX_GPU_VRAM_X_ADDRESS_PERIOD)));
	vec4 rawPixel = texelFetch(u_vram, logicalCoord, 0);
	uvec2 bytes = uvec2(rawPixel.rg * 255.0 + 0.5);
	return bytes.x | (bytes.y << 8u);
}

uvec4 rgb555Pixel(uint word) {
	uvec3 color5 = uvec3(word & 0x1fu, (word >> 5u) & 0x1fu, (word >> 10u) & 0x1fu);
	uvec3 rgb8 = color5 * uvec3(8u) + color5 / uvec3(4u);
	return uvec4(rgb8, (word & 0x8000u) != 0u ? 128u : 0u);
}

uvec4 circuitPixel(uint outputX, uint outputY) {
#if defined(GX_GPU_SCANOUT_LINEAR)
	uint sourceX = u_circuit[0].x + outputX - u_circuit[0].z;
#if defined(GX_GPU_INTERLACED_FIELD)
	uint sourceY = u_circuit[3].x + ((outputY - u_circuit[2].w) >> 1u) * u_circuit[3].y;
#else
	uint sourceY = u_circuit[3].x + outputY - u_circuit[2].w;
#endif
	return rgb555Pixel(rawWordAtAddress(sourceY * uint(GX_GPU_VRAM_X_ADDRESS_PERIOD) + sourceX));
#else
	uint sourceXNumerator = u_circuit[1].y + (outputX - u_circuit[0].z) * u_circuit[1].w;
	uint sourceX = u_circuit[0].x + ((sourceXNumerator * u_circuit[2].y) >> 18u);
	uint sourceY = u_circuit[0].y
		+ ((((outputY - u_circuit[0].w) * u_circuit[1].x) >> 18u) * u_circuit[2].x)
		+ u_circuit[1].z;
	return rgb555Pixel(rawWordAtAddress(sourceY * uint(GX_GPU_VRAM_X_ADDRESS_PERIOD) + sourceX));
#endif
}

vec4 outputPixel(uint outputX, uint outputY) {
	uvec4 pixel = circuitPixel(outputX, outputY);
#if defined(GX_GPU_SCANOUT_DOUBLE_ALPHA)
	pixel.a = min(pixel.a << 1u, 255u);
#endif
	return vec4(pixel) / 255.0;
}
#endif

void main() {
#if defined(GX_GPU_INTERLACED_FIELD_SHOW)
	// u_interlace: stored row of the first field line, output height, width, field.
	uint outputY = u_interlace.y - 1u - uint(gl_FragCoord.y);
	uint fieldLine = outputY < u_interlace.w ? 0u : (outputY - u_interlace.w) >> 1u;
	outputColor = texelFetch(u_vram, ivec2(int(uint(gl_FragCoord.x)), int(u_interlace.x - fieldLine)), 0);
#elif defined(GX_GPU_INTERLACED_FIELD)
	uint storageY = uint(gl_FragCoord.y);
	uint localStorageY = storageY - u_interlace.w;
	uint fieldLine = u_interlace.x - 1u - localStorageY;
	uint outputY = u_interlace.z + fieldLine * 2u;
	outputColor = outputPixel(uint(gl_FragCoord.x), outputY);
#else
	uint outputY = u_circuit[2].z - 1u - uint(gl_FragCoord.y);
	outputColor = outputPixel(uint(gl_FragCoord.x), outputY);
#endif
}
