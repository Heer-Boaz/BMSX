#version 300 es
precision highp float;

#include "gx_gpu_display.glsl"

uniform sampler2D u_texture;

in vec2 v_texcoord;
out vec4 outputColor;

void main() {
	outputColor = vec4(gxDisplayPixel(u_texture, v_texcoord), 1.0);
}
