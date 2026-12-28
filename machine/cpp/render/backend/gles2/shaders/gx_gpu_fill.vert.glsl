precision highp float;

#include "gx_gpu_raster_position.glsl"

attribute vec2 a_position;
attribute vec3 a_color;
varying vec3 v_color;

void main() {
	gl_Position = gxRasterPosition(a_position);
	v_color = a_color + vec3(0.5 + 1.0 / 8192.0);
}
