#version 300 es
precision highp float;
precision highp int;

layout(location = 0) in vec2 a_position;
layout(location = 1) in vec3 a_color;
out vec3 v_color;
#if GX_GPU_TEXTURED
layout(location = 2) in vec4 a_uv;
layout(location = 3) in uvec4 a_textureSource;
out vec2 v_uv;
flat out ivec4 v_textureSource;
#endif

void main() {
	vec2 position = a_position;
#if GX_GPU_TEXTURED
	position += vec2(0.5);
	// Resolve the Q12 residual at the vertex. Half a step keeps integral
	// addresses on the same side of an FP32 interpolation tie.
	v_uv = a_uv.xy + a_uv.zw * (1.0 / 4096.0) + vec2(1.0 / 8192.0);
	v_textureSource = ivec4(a_textureSource);
#endif
	gl_Position = vec4(position * (2.0 / float(GX_GPU_RASTER_VIEWPORT_EXTENT)), 0.0, 1.0);
	v_color = a_color + vec3(0.5 + 1.0 / 8192.0);
}
