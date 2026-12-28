#version 300 es
precision highp float;
precision highp int;

uniform sampler2D u_texture;
uniform ivec2 u_source;
out vec4 outputColor;

void main() {
	ivec2 position = ivec2(gl_FragCoord.xy);
	position.y *= 2;
	outputColor = texelFetch(u_texture, u_source + position, 0);
}
