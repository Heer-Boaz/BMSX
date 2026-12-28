#ifdef GX_GPU_FRAMEBUFFER_FETCH_ARM
#extension GL_ARM_shader_framebuffer_fetch : require
#elif defined(GX_GPU_FRAMEBUFFER_FETCH_EXT)
#extension GL_EXT_shader_framebuffer_fetch : require
#endif

precision mediump float;
precision mediump int;

#include "gx_gpu_words.glsl"
#include "gx_gpu_destination.glsl"

varying mediump vec4 v_line;
varying mediump vec3 v_color;
varying mediump vec3 v_high;
varying mediump vec3 v_mid;
varying mediump vec3 v_low;

void main() {
	// The signed edge is integral at a pixel centre. Accept only the
	// positive half-pixel tie (Y advances; X holds).
	float edge = floor(v_line.x + v_line.y + 0.5);
	if (edge <= -v_line.z || edge > v_line.z) discard;
	ivec2 storageCoord = ivec2(gl_FragCoord.xy);
	ivec2 coord = gxLogicalCoord(storageCoord);
	// Mali-400 has no fragment highp. Split the Q12 product in base 32;
	// integer partial products and carries fit the mediump significand.
	float k = floor(v_line.w + 0.5);
	float hi = floor(k * (1.0 / 32.0));
	float lo = k - hi * 32.0;
	vec3 carry = v_mid * lo + v_low * hi + floor(v_low * lo * (1.0 / 32.0));
	vec3 q = v_high * k + v_mid * hi + floor(carry * (1.0 / 32.0));
	vec3 rgb = v_color + floor((q + vec3(2.0)) * 0.25);
	gl_FragColor = gxWritePixel(rgb8ToRgb5(rgb, coord), 0.0, true, storageCoord);
}
