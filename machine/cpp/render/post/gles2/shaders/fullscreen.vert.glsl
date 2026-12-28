precision highp float;

attribute vec2 a_position;

// -1 keeps GL's bottom-up rows of a render texture; +1 puts the top of the
// image in row 0, where the libretro backbuffer starts its scanout.
uniform float u_rowDirection;
#ifdef BMSX_GLES2_SOFTWARE_GX
uniform vec3 u_sourceTransform;
#endif

varying vec2 v_texcoord;

void main() {
	vec2 clipSpace = (a_position * 2.0 - 1.0) * vec2(1.0, u_rowDirection);
	gl_Position = vec4(clipSpace, 0.0, 1.0);
	v_texcoord = vec2(a_position.x, 1.0 - a_position.y);
#ifdef BMSX_GLES2_SOFTWARE_GX
	v_texcoord = v_texcoord * u_sourceTransform.xy + vec2(0.0, u_sourceTransform.z);
#endif
}
