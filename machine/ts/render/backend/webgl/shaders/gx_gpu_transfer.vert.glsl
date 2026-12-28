#version 300 es
precision highp float;

layout(location = 0) in vec2 a_position;
layout(location = 1) in vec2 a_source;
out vec2 v_source;

void main() {
	const vec2 size = vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS));
	gl_Position = vec4(a_position * (2.0 / size) - 1.0, 0.0, 1.0);
	v_source = a_source;
}
