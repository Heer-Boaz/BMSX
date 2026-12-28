precision highp float;
#define GX_GPU_PLANE_VERTEX
#include "gx_gpu_raster_position.glsl"
#include "gx_gpu_plane.glsl"

attribute vec4 a_position;
attribute vec3 a_color;
attribute vec4 a_dx;
attribute vec4 a_dy;
#if GX_GPU_PLANES != 1
attribute vec4 a_uv;
uniform mediump vec4 u_textureWindow;
varying vec4 v_textureSource;
#endif
#if GX_GPU_PLANES == 3
attribute vec4 a_uvLow;
attribute vec2 a_uvHigh;
#endif

// Two balanced base-32 digits fit in [-528,495]. Split in the highp
// vertex stage, before passing the two halves through mediump varyings.
void splitStep(vec4 stepWord, out vec3 lo, out vec3 hi) {
	vec3 upper = mod(floor(stepWord.w * vec3(1.0, 1.0 / 16.0, 1.0 / 256.0)), 16.0);
	vec3 word = stepWord.xyz + upper * 65536.0;
	hi = floor((word + 528.0) * (1.0 / 1024.0));
	lo = word - hi * 1024.0;
	hi -= floor((hi + 528.0) * (1.0 / 1024.0)) * 1024.0;
}

void main() {
	gl_Position = gxRasterPosition(a_position.xy + vec2(0.5));
	v_color = a_color;
	vec3 lx, ly, hx, hy;
	splitStep(a_dx, lx, hx);
	splitStep(a_dy, ly, hy);
#if GX_GPU_PLANES != 2
	v_lowX = vec4(lx, a_position.z);
	v_lowY = vec4(ly, a_position.w);
	v_highX = vec4(hx, 0.0);
	v_highY = vec4(hy, 0.0);
#endif
#if GX_GPU_PLANES != 1
	vec2 texel = mod(a_uv.xy, 256.0);
#if GX_GPU_PLANES == 3
	v_highX.w = texel.x;
	v_highY.w = texel.y;
	splitStep(vec4(a_uvLow.xy, 0.0, a_uvHigh.x), lx, hx);
	splitStep(vec4(a_uvLow.zw, 0.0, a_uvHigh.y), ly, hy);
#else
	v_anchor = vec4(a_position.zw, texel);
#endif
	v_uvDx = vec4(lx.xy, hx.xy);
	v_uvDy = vec4(ly.xy, hy.xy);
	const vec2 size = vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS));
	vec2 page = floor(a_uv.xy / 256.0) * vec2(64.0, 256.0);
	v_textureSource = (vec4(page + u_textureWindow.zw, a_uv.zw) + vec4(0.5) - size.xyxy) / size.xyxy;
#endif
}
