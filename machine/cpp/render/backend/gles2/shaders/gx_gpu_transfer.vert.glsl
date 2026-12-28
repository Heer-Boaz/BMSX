precision highp float;

attribute vec2 a_position;
attribute vec2 a_source;
uniform vec3 u_sourceScale;
varying mediump vec2 v_sourceUv;

void main() {
	vec2 clip = a_position * (2.0 / vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS))) - 1.0;
	gl_Position = vec4(clip, 0.0, 1.0);
	v_sourceUv = a_source * u_sourceScale.xy + vec2(0.0, u_sourceScale.z);
}
