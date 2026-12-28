precision highp float;

attribute vec2 a_position;
attribute vec2 a_sourceOffset;
uniform vec2 u_sourceScale;
varying mediump vec2 v_sourceUv;

void main() {
	vec2 clip = a_position * (2.0 / vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS))) - 1.0;
	gl_Position = vec4(clip, 0.0, 1.0);
	v_sourceUv = (a_position + a_sourceOffset) * u_sourceScale;
}
