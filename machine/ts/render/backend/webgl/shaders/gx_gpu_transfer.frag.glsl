#version 300 es
precision highp float;
precision highp int;

#if GX_GPU_CPU_UPLOAD
uniform highp usampler2D u_source;
#else
uniform highp sampler2D u_source;
#endif
uniform float u_setMaskBit;
in vec2 v_source;
out vec4 outputColor;

void main() {
#if GX_GPU_CPU_UPLOAD
	uint word = texelFetch(u_source, ivec2(v_source), 0).r;
	vec3 rgb = vec3(uvec3(word, word >> 5u, word >> 10u) & 31u) * (1.0 / 31.0);
	outputColor = vec4(rgb, max(float(word >> 15u), u_setMaskBit));
#else
	vec4 pixel = texelFetch(u_source, ivec2(v_source), 0);
	outputColor = vec4(pixel.rgb, max(pixel.a, u_setMaskBit));
#endif
}
