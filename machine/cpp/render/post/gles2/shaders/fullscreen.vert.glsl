precision highp float;

attribute vec2 a_position;
attribute vec2 a_texcoord;

uniform highp vec2 u_resolution;
// -1 keeps GL's bottom-up rows of a render texture; +1 puts the top of the
// image in row 0, where the libretro backbuffer starts its scanout.
uniform float u_rowDirection;
#ifdef BMSX_GLES2_SOFTWARE_GX
uniform vec2 u_sourceRows;
#endif

varying vec2 v_texcoord;

void main() {
	vec2 clipSpace = ((a_position / u_resolution) * 2.0 - 1.0) * vec2(1.0, u_rowDirection);
	gl_Position = vec4(clipSpace, 0.0, 1.0);
	v_texcoord = a_texcoord;
#ifdef BMSX_GLES2_SOFTWARE_GX
	v_texcoord.y = a_texcoord.y * u_sourceRows.x + u_sourceRows.y;
#endif
}
