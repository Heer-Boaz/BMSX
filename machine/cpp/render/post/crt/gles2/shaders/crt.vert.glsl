precision highp float;

attribute vec2 a_position;
attribute vec2 a_texcoord;

uniform highp vec2 u_resolution;
uniform vec2 u_srcTexel;

varying vec2 v_texcoord;
// The blur tap, a third of a texel towards the next source pixel. Placed here it
// interpolates exactly; computed per fragment it would lose a sixth of a texel
// to fp16 on Mali-400.
varying vec2 v_nearTexcoord;

void main() {
	// The CRT draws only to the libretro backbuffer, which holds the top of the
	// image in row 0.
	vec2 clipSpace = (a_position / u_resolution) * 2.0 - 1.0;
	gl_Position = vec4(clipSpace, 0.0, 1.0);
	v_texcoord = a_texcoord;
	v_nearTexcoord = a_texcoord + u_srcTexel * (1.0 / 3.0);
}
