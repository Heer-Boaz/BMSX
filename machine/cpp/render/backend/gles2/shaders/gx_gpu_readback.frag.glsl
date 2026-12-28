precision mediump float;
precision mediump int;

#include "gx_gpu_words.glsl"
#include "gx_gpu_vram_read.glsl"

// xy is the first physical coordinate, zw the wrapping periods.
uniform ivec4 u_readback;

void main() {
	ivec2 coord = u_readback.xy + ivec2(gl_FragCoord.xy) * ivec2(2, 1);
	if (coord.x >= u_readback.z) coord.x -= u_readback.z;
	if (coord.y >= u_readback.w) coord.y -= u_readback.w;
	ivec2 first = gxRgb5WordBytes(gxVramPixel(coord));
	coord.x = coord.x + 1 == u_readback.z ? 0 : coord.x + 1;
	ivec2 second = gxRgb5WordBytes(gxVramPixel(coord));
	gl_FragColor = vec4(first, second) / 255.0;
}
