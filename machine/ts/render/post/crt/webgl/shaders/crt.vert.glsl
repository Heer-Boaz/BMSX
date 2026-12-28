#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform float u_srcTexelX;
uniform vec2 u_noiseOffset;

out vec2 v_texcoord;
out vec2 v_left;
out vec2 v_right;
out vec2 v_noiseUv;

void main() {
	vec2 uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
	gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
	vec2 dx = vec2(u_srcTexelX, 0.0);
	v_texcoord = uv;
	v_left = uv - dx;
	v_right = uv + dx;
	// Grain follows the output pixel, not the bottom-up source texture.
	v_noiseUv = (vec2(uv.x, 1.0 - uv.y) * u_resolution + u_noiseOffset) / vec2(512.0, 256.0);
}
