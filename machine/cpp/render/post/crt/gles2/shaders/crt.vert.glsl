precision highp float;

attribute vec2 a_position;
attribute vec2 a_texcoord;

uniform highp vec2 u_resolution;
uniform vec2 u_srcTexel;

varying vec2 v_texcoord;
// The blur taps, a twelfth of a texel before and after the fragment: from the
// centre of a source pixel's half that is a third of a texel towards the
// neighbour on that side. Placed here they interpolate exactly; computed per
// fragment they would drown in fp16 on Mali-400.
varying vec2 v_nearBefore;
varying vec2 v_nearAfter;

void main() {
	// The CRT draws only to the libretro backbuffer, which holds the top of the
	// image in row 0.
	vec2 clipSpace = (a_position / u_resolution) * 2.0 - 1.0;
	gl_Position = vec4(clipSpace, 0.0, 1.0);
	v_texcoord = a_texcoord;
	v_nearBefore = a_texcoord - u_srcTexel * (1.0 / 12.0);
	v_nearAfter = a_texcoord + u_srcTexel * (1.0 / 12.0);
}
