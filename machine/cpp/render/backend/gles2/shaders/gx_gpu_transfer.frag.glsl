#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
precision highp int;
#else
precision mediump float;
precision mediump int;
#endif

uniform sampler2D u_source;
uniform sampler2D u_vram;
uniform int u_checkMaskBit;
uniform int u_setMaskBit;
#ifdef GX_GPU_CACHED_TARGETS
uniform vec2 u_targetOrigin;
#else
#define u_targetOrigin vec2(0.0)
#endif
varying mediump vec2 v_sourceUv;

void main() {
	if (u_checkMaskBit != 0) {
		vec2 coord = (gl_FragCoord.xy + u_targetOrigin)
			/ vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS));
		if (texture2D(u_vram, coord).a != 0.0) discard;
	}
	vec4 sourcePixel = texture2D(u_source, v_sourceUv);
	sourcePixel.a = max(sourcePixel.a, float(u_setMaskBit));
	gl_FragColor = sourcePixel;
}
