precision highp float;

#include "gx_gpu_display.glsl"

uniform sampler2D u_texture;
varying vec2 v_texcoord;

void main() {
	gl_FragColor = vec4(gxDisplayPixel(u_texture, v_texcoord), 1.0);
}
