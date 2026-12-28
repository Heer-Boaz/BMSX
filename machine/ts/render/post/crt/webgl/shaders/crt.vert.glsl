#version 300 es
precision highp float;

in vec2 a_position;
in vec2 a_texcoord;

uniform vec2 u_resolution;
uniform float u_srcTexelX;
uniform vec2 u_noiseOffset;

out vec2 v_texcoord;
out vec2 v_left;
out vec2 v_right;
out vec2 v_noiseUv;

void main() {
	vec2 clipSpace = ((a_position / u_resolution) * 2.0 - 1.0) * vec2(1.0, -1.0);
	gl_Position = vec4(clipSpace, 0.0, 1.0);
	vec2 dx = vec2(u_srcTexelX, 0.0);
	v_texcoord = a_texcoord;
	v_left = a_texcoord - dx;
	v_right = a_texcoord + dx;
	// Grain follows the output pixel, not the bottom-up source texture.
	v_noiseUv = (a_position + u_noiseOffset) / vec2(512.0, 256.0);
}
