#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_texcoord;
varying float v_dx;
varying vec2 v_edge;
varying vec2 v_noiseUv;
#ifdef BMSX_CRT_MALI
varying vec2 v_mask;
varying vec2 v_phase;
#else
varying float v_triad;
#endif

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
	float dx = u_srcTexelX * u_sourceTransform.x;
	uv = uv * u_sourceTransform.xy + u_sourceTransform.zw;
	// Interpolate the centre only. On the Mali-400 a half-float endpoint
	// of 2 + dx can move a neighbour tap into the next texel.
	v_texcoord = uv;
	v_dx = dx;
	v_edge = u_sourceTransform.zz + vec2(dx * 0.5, u_sourceTransform.x - dx * 0.5);

	// Shift by whole tiles to keep interpolated texel centres near zero on
	// mediump GPUs. The nearest sampler repeats the tile.
	vec2 tiles = u_resolution / BMSX_CRT_NOISE_SIZE;
	vec2 phase = u_noiseOffset / BMSX_CRT_NOISE_SIZE;
#ifdef BMSX_CRT_MALI
	v_noiseUv = a_position * tiles - floor(0.5 + 0.5 * tiles);
	v_phase = phase;
	// Keep the triad in centred pixel coordinates until sampling. Rounding
	// the vertex positions in thirds loses the periodicity on mediump.
	v_mask = a_position * u_resolution * vec2(1.0, 0.5)
		- vec2(3.0, 1.0) * floor(u_resolution * vec2(1.0/6.0, 0.25));
#else
	v_noiseUv = a_position * tiles + phase - floor(phase + 0.5 + 0.5 * tiles);
	v_triad = a_position.x * u_resolution.x / 3.0 - floor(u_resolution.x / 6.0);
#endif
}
