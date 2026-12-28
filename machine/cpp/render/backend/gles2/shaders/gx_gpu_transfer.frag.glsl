#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
precision highp int;
#else
precision mediump float;
precision mediump int;
#endif

uniform sampler2D u_source;
uniform int u_setMaskBit;
varying mediump vec2 v_sourceUv;

void main() {
	vec4 sourcePixel = texture2D(u_source, v_sourceUv);
	sourcePixel.a = max(sourcePixel.a, float(u_setMaskBit));
	gl_FragColor = sourcePixel;
}
