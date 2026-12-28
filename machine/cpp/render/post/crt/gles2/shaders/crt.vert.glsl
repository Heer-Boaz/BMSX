precision highp float;

attribute vec2 a_position;
attribute vec2 a_texcoord;

uniform vec2 u_resolution;
uniform float u_srcTexelX;
uniform vec2 u_noiseOffset;
#ifdef BMSX_GLES2_SOFTWARE_GX
uniform vec2 u_sourceRows;
#endif

varying vec2 v_texcoord;
varying vec2 v_left;
varying vec2 v_right;
varying vec2 v_noiseUv;

void main() {
	// The libretro backbuffer holds the top of the image in row 0.
	gl_Position = vec4((a_position / u_resolution) * 2.0 - 1.0, 0.0, 1.0);
	v_texcoord = a_texcoord;
#ifdef BMSX_GLES2_SOFTWARE_GX
	v_texcoord.y = a_texcoord.y * u_sourceRows.x + u_sourceRows.y;
#endif
	// A horizontal colour separation of one source pixel at any output
	// scale. All taps follow the same field and can issue independently.
	vec2 dx = vec2(u_srcTexelX, 0.0);
	v_left = v_texcoord - dx;
	v_right = v_texcoord + dx;

	// Shift by whole tiles to keep interpolated texel centres near zero on
	// mediump GPUs. The nearest sampler repeats the tile.
	vec2 tiles = u_resolution / BMSX_CRT_NOISE_SIZE;
	vec2 phase = u_noiseOffset / BMSX_CRT_NOISE_SIZE;
	v_noiseUv = a_texcoord * tiles + phase - floor(phase + 0.5 + 0.5 * tiles);
}
