#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_texcoord;
varying float v_dx;
varying vec2 v_edge;
varying vec2 v_noiseUv;
varying vec2 v_mask;

precision highp float;

attribute vec2 a_position;

uniform vec2 u_resolution;
uniform float u_srcTexelX;
uniform vec2 u_noiseOffset;
uniform vec4 u_sourceTransform;

void main() {
	// The libretro backbuffer holds the top of the image in row 0.
	gl_Position = vec4(a_position * 2.0 - 1.0, 0.0, 1.0);
#ifdef BMSX_CRT_SIGNAL
	vec2 uv = a_position;
#else
	vec2 uv = vec2(a_position.x, 1.0 - a_position.y);
#endif
	float dx = u_srcTexelX * u_sourceTransform.x;
	uv = uv * u_sourceTransform.xy + u_sourceTransform.zw;
	// Interpolate the centre only. On the Mali-400 a half-float endpoint
	// of 2 + dx can move a neighbour tap into the next texel.
	v_texcoord = uv;
	v_dx = dx;
	v_edge = u_sourceTransform.zz + vec2(dx * 0.5, u_sourceTransform.x - dx * 0.5);

	// Shift by whole tiles. Bias the centre toward the far vertex of the
	// oversized triangle: at 1280 pixels, even a half-tile phase keeps
	// visible centres within 1024 texels and endpoints within 2048.
	vec2 tiles = u_resolution / BMSX_CRT_NOISE_SIZE;
	vec2 phase = u_noiseOffset / BMSX_CRT_NOISE_SIZE;
	v_noiseUv = a_position * tiles + phase - floor(phase + 0.5 + 0.6 * tiles);
	// GLES2 gl_FragCoord can lose odd columns past 1024. Centre the
	// two-pixel periods on a whole tile to retain their half-texel phase.
	v_mask = a_position * u_resolution * 0.5 - floor(u_resolution * 0.25);
}
