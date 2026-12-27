#version 300 es
precision highp float;

in vec2 a_position;
in vec2 a_texcoord;

uniform highp vec2 u_resolution;
uniform vec2 u_srcTexel;
// Target pixels per source pixel: 1 or 2.
uniform float u_targetScale;

uniform vec2 u_noiseOffset;

out vec2 v_texcoord;
out vec2 v_noiseUv;
// The blur taps, a third of a texel from the centre of the fragment's part of
// its source pixel towards the neighbour on that side: at scale 2 a twelfth of
// a texel before and after the fragment, at scale 1 a third of a texel after
// it. Placed here they interpolate exactly; computed per fragment they would
// drown in fp16 on Mali-400.
out vec2 v_nearBefore;
out vec2 v_nearAfter;

void main() {
	vec2 clipSpace = ((a_position / u_resolution) * 2.0 - 1.0) * vec2(1.0, -1.0);
	gl_Position = vec4(clipSpace, 0.0, 1.0);
	v_texcoord = a_texcoord;
	// One grain per output pixel. The nearest sampler repeats the noise tile.
	v_noiseUv = (a_texcoord * u_resolution + u_noiseOffset) / vec2(512.0, 256.0);
	float nearOffset = u_targetScale == 2.0 ? 1.0 / 12.0 : 1.0 / 3.0;
	v_nearBefore = a_texcoord - u_srcTexel * nearOffset;
	v_nearAfter = a_texcoord + u_srcTexel * nearOffset;
}
