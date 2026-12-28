precision highp float;

#include "gx_gpu_raster_position.glsl"

attribute vec2 a_position;
attribute vec4 a_color;
attribute vec4 a_uv;
attribute vec4 a_textureSource;

varying mediump vec4 v_line;
varying mediump vec3 v_color;
varying mediump vec3 v_high;
varying mediump vec3 v_mid;
varying mediump vec3 v_low;

void main() {
	// Native RHI line quad. The two end edges include the endpoint pixels;
	// widen the minor axis by one pixel on each side for DDA selection.
	vec2 delta = vec2(a_textureSource.x, a_uv.x);
	vec2 extent = abs(delta);
	bool horizontal = extent.x > extent.y;
	float endpoint = mod(a_color.w, 2.0);
	bool descending = delta.y < 0.0;
	float along = !horizontal && descending ? 1.0 - endpoint : endpoint;
	float across = a_color.w < 2.0 ? -1.0 : 2.0;
	vec2 corner = horizontal ? vec2(along, across) : vec2(across, along);
	gl_Position = gxRasterPosition(a_position + endpoint * delta + corner);

	// Interpolate the signed edge and major-axis step. Evaluate the edge
	// relative to each endpoint, not the VRAM origin. Shifting descending
	// edges by one row keeps all four vertex values integral within ±2046.
	if (extent.x + extent.y == 0.0) extent.y = 1.0;
	float steps = max(extent.x, extent.y);
	float edge = extent.x * (descending ? 1.0 - corner.y : corner.y) - extent.y * corner.x;
	v_line = vec4(edge, (extent.y - extent.x) * 0.5, steps * 0.5, endpoint * (steps + 1.0) - 0.5);
	v_color = a_color.rgb;
	v_high = a_uv.yzw;
	v_mid = floor(a_textureSource.yzw * (1.0 / 32.0));
	v_low = a_textureSource.yzw - v_mid * 32.0;
}
