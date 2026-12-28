#version 300 es

void main() {
	ivec2 corner = ivec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
	gl_Position = vec4(vec2(corner) * 2.0 - 1.0, 0.0, 1.0);
}
