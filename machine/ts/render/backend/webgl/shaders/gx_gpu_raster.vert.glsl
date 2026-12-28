#version 300 es
precision highp float;
precision highp int;

layout(location = 0) in vec4 a_position;
layout(location = 1) in vec4 a_color;
flat out ivec3 v_color;
#if GX_GPU_PLANES
layout(location = 2) in uvec4 a_uv;
layout(location = 4) in uvec4 a_dx;
layout(location = 5) in uvec4 a_dy;
flat out ivec2 v_anchor;
#if GX_GPU_PLANES != 2
flat out ivec3 v_colorDx;
flat out ivec3 v_colorDy;
#endif
#if GX_GPU_PLANES == 3
layout(location = 6) in uvec4 a_uvLow;
layout(location = 7) in uvec2 a_uvHigh;
#endif
ivec3 unpackStep(uvec4 stepWord) {
	uvec3 high = (stepWord.www >> uvec3(0, 4, 8)) & 15u;
	return ivec3(stepWord.xyz | (high << 16u));
}
#elif GX_GPU_TEXTURED || GX_GPU_LINE
layout(location = 2) in vec4 a_uv;
layout(location = 3) in uvec4 a_textureSource;
#endif
#if GX_GPU_LINE
flat out ivec4 v_line;
flat out ivec3 v_slope;
#elif GX_GPU_TEXTURED
flat out ivec4 v_textureSource;
#if GX_GPU_PLANES
flat out ivec2 v_texel;
flat out ivec4 v_uvStep;
#else
out vec2 v_uv;
#endif
#endif

void main() {
	vec2 position = a_position.xy;
	v_color = ivec3(a_color.rgb);
#if GX_GPU_LINE
	// Conservative native RHI quad. The line's unused texture attributes
	// carry its signed direction and three Q12 colour slopes.
	ivec2 delta = ivec2(int(a_textureSource.x), int(a_uv.x));
	bool horizontal = delta.x > abs(delta.y);
	float endpoint = mod(a_color.w, 2.0);
	float along = !horizontal && delta.y < 0 ? 1.0 - endpoint : endpoint;
	float across = a_color.w < 2.0 ? -1.0 : 2.0;
	position += endpoint * vec2(delta) + (horizontal ? vec2(along, across) : vec2(across, along));
	v_line = ivec4(ivec2(a_position.xy), delta);
	v_slope = ivec3(a_uv.yzw) * 1024 + ivec3(a_textureSource.yzw);
#elif GX_GPU_PLANES
	position += vec2(0.5);
	v_anchor = ivec2(a_position.zw);
#if GX_GPU_PLANES != 2
	v_colorDx = unpackStep(a_dx);
	v_colorDy = unpackStep(a_dy);
#endif
#if GX_GPU_TEXTURED
	v_texel = ivec2(a_uv.xy & 255u);
	v_textureSource = ivec4((a_uv.xy >> 8u) * uvec2(64, 256), a_uv.zw);
#if GX_GPU_PLANES == 3
	v_uvStep = ivec4(unpackStep(uvec4(a_uvLow.xy, 0u, a_uvHigh.x)).xy,
		unpackStep(uvec4(a_uvLow.zw, 0u, a_uvHigh.y)).xy);
#else
	v_uvStep = ivec4(unpackStep(a_dx).xy, unpackStep(a_dy).xy);
#endif
#endif
#elif GX_GPU_TEXTURED
	position += vec2(0.5);
	v_uv = a_uv.xy + vec2(0.5);
	v_textureSource = ivec4(a_textureSource);
#endif
	gl_Position = vec4(position * (2.0 / float(GX_GPU_RASTER_VIEWPORT_EXTENT)), 0.0, 1.0);
}
