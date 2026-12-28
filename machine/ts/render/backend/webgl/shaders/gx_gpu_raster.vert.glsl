#version 300 es
precision highp float;
precision highp int;

layout(location = 0) in vec2 a_position;
layout(location = 1) in vec4 a_color;
#if GX_GPU_TEXTURED || GX_GPU_LINE
layout(location = 2) in vec4 a_uv;
layout(location = 3) in uvec4 a_textureSource;
#endif
#if GX_GPU_LINE
flat out ivec4 v_line;
flat out ivec3 v_color;
flat out ivec3 v_slope;
#else
out vec3 v_color;
#if GX_GPU_TEXTURED
out vec2 v_uv;
flat out ivec4 v_textureSource;
#endif
#endif

void main() {
	vec2 position = a_position;
#if GX_GPU_LINE
	// Conservative native RHI quad. The line's unused texture attributes
	// carry its signed direction and three Q12 colour slopes.
	ivec2 delta = ivec2(int(a_textureSource.x), int(a_uv.x));
	bool horizontal = delta.x > abs(delta.y);
	float endpoint = mod(a_color.w, 2.0);
	float along = !horizontal && delta.y < 0 ? 1.0 - endpoint : endpoint;
	float across = a_color.w < 2.0 ? -1.0 : 2.0;
	position += endpoint * vec2(delta) + (horizontal ? vec2(along, across) : vec2(across, along));
	v_line = ivec4(ivec2(a_position), delta);
	v_color = ivec3(a_color.rgb);
	v_slope = ivec3(a_uv.yzw) * 1024 + ivec3(a_textureSource.yzw);
#else
	v_color = a_color.rgb + vec3(0.5 + 1.0 / 8192.0);
#if GX_GPU_TEXTURED
	position += vec2(0.5);
	// Resolve the Q12 residual at the vertex. Half a step keeps integral
	// addresses on the same side of an FP32 interpolation tie.
	v_uv = a_uv.xy + a_uv.zw * (1.0 / 4096.0) + vec2(1.0 / 8192.0);
	v_textureSource = ivec4(a_textureSource);
#endif
#endif
	gl_Position = vec4(position * (2.0 / float(GX_GPU_RASTER_VIEWPORT_EXTENT)), 0.0, 1.0);
}
