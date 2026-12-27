precision mediump float;
precision mediump int;
varying mediump vec2 v_uv;
uniform sampler2D u_source;
#ifdef BMSX_INTERLACED
// u_source is the even field.
varying mediump vec2 v_oddUv;
uniform sampler2D u_oddField;
uniform float u_bottomField;
uniform float u_missingField;
uniform vec4 u_background;
#endif

#include "gx_gpu_words.glsl"

void main() {
#ifdef BMSX_INTERLACED
	float field = mod(floor(gl_FragCoord.y) + u_bottomField, 2.0);
	if (abs(field - u_missingField) < 0.5) {
		gl_FragColor = u_background;
		return;
	}
	vec4 word = field < 0.5 ? texture2D(u_source, v_uv) : texture2D(u_oddField, v_oddUv);
#else
	vec4 word = texture2D(u_source, v_uv);
#endif
	gl_FragColor = vec4(rgb555Pixel(gxWordBytes(word))) / 255.0;
}
