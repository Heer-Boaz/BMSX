precision highp float;

#include "gx_gpu_raster_position.glsl"

attribute vec2 a_position;
attribute vec3 a_color;
attribute vec2 a_uv;
attribute vec4 a_textureSource;
uniform mediump vec4 u_textureWindow;
varying vec2 v_uv;
varying vec3 v_color;
varying vec4 v_textureSource;

void main() {
	gl_Position = gxRasterPosition(a_position + vec2(0.5));
	v_uv = (a_uv + vec2(0.5)) / u_textureWindow.xy;
	v_color = a_color;
	// Fold E2's forced bits into the page address. Shifting both origins
	// back one texture period keeps centres exact on mediump even when a
	// page or CLUT wraps through the last VRAM column.
	const vec2 size = vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS));
	vec4 base = a_textureSource + vec4(u_textureWindow.zw, 0.0, 0.0);
	v_textureSource = (base + vec4(0.5) - size.xyxy) / size.xyxy;
}
