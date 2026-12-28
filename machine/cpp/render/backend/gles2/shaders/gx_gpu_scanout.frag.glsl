#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
precision highp int;
#else
precision mediump float;
precision mediump int;
#endif

#include "gx_gpu_words.glsl"
#include "gx_gpu_vram_read.glsl"

uniform ivec4 u_circuit[3];
varying mediump vec2 v_scanout;

void main() {
	ivec2 position = ivec2(v_scanout * float(GX_SCANOUT_EXTENT));
	int x = position.x;
	int line = position.y - u_circuit[0].z;
#if GX_GPU_INTERLACED_FIELD
	line = line < 0 ? 0 : line / 2;
#endif
#if GX_GPU_SCANOUT_LINEAR
	int column = u_circuit[0].x + x;
	int carry = column / GX_GPU_VRAM_X_ADDRESS_PERIOD;
	column -= carry * GX_GPU_VRAM_X_ADDRESS_PERIOD;
#else
	// Separate whole signal periods before dividing. Only the small
	// residue needs a non-power-of-two division; sample its centre
	// so rounding a reciprocal never moves a pixel across a boundary.
	int period = u_circuit[1].z * u_circuit[2].y;
	int groups = x / period;
	int origin = u_circuit[0].x + (groups * u_circuit[1].y) * u_circuit[2].y;
	int carry = origin / GX_GPU_VRAM_X_ADDRESS_PERIOD;
	int residue = u_circuit[1].x + (x - groups * period) * u_circuit[1].y;
	int fine = int(floor((float(residue) + 0.5) / float(u_circuit[1].z)));
	int column = (origin - carry * GX_GPU_VRAM_X_ADDRESS_PERIOD) + fine;
	int wrap = column / GX_GPU_VRAM_X_ADDRESS_PERIOD;
	column -= wrap * GX_GPU_VRAM_X_ADDRESS_PERIOD;
	carry += wrap;
	line = int((float(line) + 0.5) / float(u_circuit[1].w));
#endif
	int row = u_circuit[0].y + line * u_circuit[2].x;
	row -= (row / GX_GPU_VRAM_TEXTURE_ROWS) * GX_GPU_VRAM_TEXTURE_ROWS;
	row += carry;
	row -= (row / GX_GPU_VRAM_TEXTURE_ROWS) * GX_GPU_VRAM_TEXTURE_ROWS;

	vec4 pixel = gxVramPixel(ivec2(column, row));
	vec3 color5 = gxColor5(pixel);
	vec3 rgb = (color5 * 8.0 + floor(color5 * 0.25)) * (1.0 / 255.0);
	gl_FragColor = vec4(rgb, max(pixel.a, float(u_circuit[0].w)));
}
