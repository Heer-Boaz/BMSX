#version 300 es
precision highp float;

out vec2 v_texcoord;

void main() {
	v_texcoord = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
	gl_Position = vec4(v_texcoord * 2.0 - 1.0, 0.0, 1.0);
}
