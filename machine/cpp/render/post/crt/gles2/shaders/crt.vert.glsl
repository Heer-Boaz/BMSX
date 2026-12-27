precision highp float;

attribute vec2 a_position;
attribute vec2 a_texcoord;

uniform highp vec2 u_resolution;
uniform vec2 u_srcTexel;
uniform vec2 u_noiseOffset;
varying vec2 v_noiseUv;

// The program owner supplies BMSX_CRT_SCALE, the target pixels per source pixel.

varying vec2 v_texcoord;
// The blur taps, a third of a texel from the centre of the fragment's part of
// its source pixel towards the neighbour on that side: at scale 2 a twelfth of
// a texel before and after the fragment, at scale 1 a third of a texel after
// it. Placed here they interpolate exactly; computed per fragment they would
// drown in fp16 on Mali-400.
varying vec2 v_nearAfter;
#if BMSX_CRT_SCALE == 2
varying vec2 v_nearBefore;
#endif

void main() {
	// The CRT draws only to the libretro backbuffer, which holds the top of the
	// image in row 0.
	vec2 clipSpace = (a_position / u_resolution) * 2.0 - 1.0;
	gl_Position = vec4(clipSpace, 0.0, 1.0);
	v_texcoord = a_texcoord;
	// One grain per output pixel. Shift by whole tiles to keep interpolated
	// texel centres near zero on mediump GPUs. GL_REPEAT wraps the samples.
	vec2 tiles = u_resolution / BMSX_CRT_NOISE_SIZE;
	vec2 phase = u_noiseOffset / BMSX_CRT_NOISE_SIZE;
	v_noiseUv = a_texcoord * tiles + phase - floor(phase + 0.5 + 0.5 * tiles);
#if BMSX_CRT_SCALE == 2
	v_nearBefore = a_texcoord - u_srcTexel * (1.0 / 12.0);
	v_nearAfter = a_texcoord + u_srcTexel * (1.0 / 12.0);
#else
	v_nearAfter = a_texcoord + u_srcTexel * (1.0 / 3.0);
#endif
}
