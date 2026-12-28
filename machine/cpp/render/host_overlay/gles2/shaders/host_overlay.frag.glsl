precision highp float;
#include "gx_gpu_display.glsl"

uniform sampler2D u_texture;
uniform int u_sample_mode;
uniform float u_screen_range;
varying vec2 v_texcoord;
varying vec4 v_color;
void main() {
	vec4 sampleColor = u_sample_mode == 3
		? vec4(gxDisplayPixel(u_texture, v_texcoord), 1.0) : texture2D(u_texture, v_texcoord);
	if (u_sample_mode == 1) sampleColor.rgb = vec3(1.0);
	if (u_sample_mode == 2) {
		vec3 distance = sampleColor.rgb;
		float median = max(min(distance.r, distance.g), min(max(distance.r, distance.g), distance.b));
		sampleColor = vec4(1.0, 1.0, 1.0, clamp(u_screen_range * (median - 0.5) + 0.5, 0.0, 1.0));
	}
	gl_FragColor = sampleColor * v_color;
}
