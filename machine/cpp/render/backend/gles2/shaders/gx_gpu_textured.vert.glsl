precision highp float;

#include "gx_gpu_raster_position.glsl"

attribute vec2 a_position;
attribute vec3 a_color;
attribute vec4 a_uv;
attribute vec4 a_textureSource;
uniform float u_rasterPhase;
varying vec2 v_uv;
varying vec3 v_color;
varying vec4 v_textureSource;

void main() {
	gl_Position = gxRasterPosition(a_position + vec2(u_rasterPhase));
	v_uv = a_uv.xy + a_uv.zw * (1.0 / 4096.0) + vec2(u_rasterPhase);
	v_color = a_color + vec3(0.5);
	v_textureSource = a_textureSource + vec4(0.5);
}
