precision mediump float;
precision mediump int;

#include "gx_gpu_vram_read.glsl"

void main() {
	gl_FragColor = gxVramPixel(ivec2(gl_FragCoord.xy));
}
