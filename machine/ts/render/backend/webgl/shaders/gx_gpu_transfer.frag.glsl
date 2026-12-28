#version 300 es
precision highp float;
precision highp int;

uniform sampler2D u_source;
uniform sampler2D u_vram;
uniform uvec4 u_transfer[8];
out vec4 outputColor;

void main() {
	uvec2 destination = uvec2(gl_FragCoord.xy);
	uvec4 origins = u_transfer[0];
	uvec4 params = u_transfer[1];
	if ((params.w & 2u) != 0u && texelFetch(u_vram, ivec2(destination), 0).g >= 0.5) discard;

	uvec2 source = (destination - origins.zw + origins.xy) & params.xy;
#ifdef GX_GPU_CPU_UPLOAD_SOURCE
	uint pixel = source.y * params.z + source.x;
	source = uvec2(pixel & params.x, pixel / (params.x + 1u));
#endif
	uvec2 bytes = uvec2(texelFetch(u_source, ivec2(source), 0).rg * 255.0 + 0.5);
	bytes.y |= (params.w & 1u) << 7u;
	outputColor = vec4(vec2(bytes) / 255.0, 0.0, 1.0);
}
