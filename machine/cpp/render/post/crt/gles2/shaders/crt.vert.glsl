#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_texcoord;
varying vec2 v_left;
varying vec2 v_right;
#ifdef BMSX_DISPLAY_VIEW
varying vec2 v_edge;
#endif
varying vec2 v_noiseUv;
varying float v_triad;

precision highp float;

attribute vec2 a_position;

uniform vec2 u_resolution;
uniform float u_srcTexelX;
uniform vec2 u_noiseOffset;
uniform vec4 u_sourceTransform;

void main() {
	// The libretro backbuffer holds the top of the image in row 0.
	gl_Position = vec4(a_position * 2.0 - 1.0, 0.0, 1.0);
	vec2 uv = vec2(a_position.x, 1.0 - a_position.y);
	vec2 dx = vec2(u_srcTexelX, 0.0);
	uv = uv * u_sourceTransform.xy + u_sourceTransform.zw;
	dx.x *= u_sourceTransform.x;
	// A horizontal colour separation of one source pixel at any output
	// scale. All taps follow the same field and can issue independently.
	v_texcoord = uv;
	v_left = uv - dx;
	v_right = uv + dx;
#ifdef BMSX_DISPLAY_VIEW
	v_edge = vec2(a_position.x, 1.0 - a_position.x) - u_srcTexelX;
#endif

	// Shift by whole tiles to keep interpolated texel centres near zero on
	// mediump GPUs. The nearest sampler repeats the tile.
	vec2 tiles = u_resolution / BMSX_CRT_NOISE_SIZE;
	vec2 phase = u_noiseOffset / BMSX_CRT_NOISE_SIZE;
	v_noiseUv = a_position * tiles + phase - floor(phase + 0.5 + 0.5 * tiles);
	// Centre this period too: mediump loses gl_FragCoord.x half-pixels at 1024.
	v_triad = a_position.x * u_resolution.x / 3.0 - floor(u_resolution.x / 6.0);
}
