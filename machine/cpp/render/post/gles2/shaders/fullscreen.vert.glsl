precision highp float;

attribute vec2 a_position;

// -1 keeps GL's bottom-up rows of a render texture; +1 puts the top of the
// image in row 0, where the libretro backbuffer starts its scanout.
uniform float u_rowDirection;
uniform vec4 u_sourceTransform;

varying vec2 v_texcoord;

void main() {
	vec2 clipSpace = (a_position * 2.0 - 1.0) * vec2(1.0, u_rowDirection);
	gl_Position = vec4(clipSpace, 0.0, 1.0);
	v_texcoord = vec2(a_position.x, 1.0 - a_position.y);
	v_texcoord = v_texcoord * u_sourceTransform.xy + u_sourceTransform.zw;
}
