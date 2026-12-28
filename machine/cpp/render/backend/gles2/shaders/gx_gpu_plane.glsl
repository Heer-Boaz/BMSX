// Q12 slopes have the same low 20 bits as the native accumulator.
// GLES2 lacks flat integers. Every vertex of a triangle carries the
// same anchor and slopes. Eight varying vectors cover RGB, UV and page.
varying mediump vec3 v_color;
#if GX_GPU_PLANES != 2
varying mediump vec4 v_lowX;
varying mediump vec4 v_lowY;
varying mediump vec4 v_highX;
varying mediump vec4 v_highY;
#define GX_ANCHOR vec2(v_lowX.w, v_lowY.w)
#define GX_TEXEL vec2(v_highX.w, v_highY.w)
#else
varying mediump vec4 v_anchor;
#define GX_ANCHOR v_anchor.xy
#define GX_TEXEL v_anchor.zw
#endif
#if GX_GPU_PLANES != 1
varying mediump vec4 v_uvDx;
varying mediump vec4 v_uvDy;
#endif

#ifndef GX_GPU_PLANE_VERTEX
// Balanced base 32: each slope digit is in [-16,15]. With at most
// 1023 x 511 steps the largest digit sum including carry is below
// 1800. Even a Mali-400 mediump fragment evaluates each integer exactly.
vec3 gxPlane(vec3 base, vec3 lx, vec3 hx, vec3 ly, vec3 hy, vec2 delta) {
	vec2 hi = floor(delta * (1.0 / 32.0));
	vec2 lo = delta - hi * 32.0;
	vec3 x1 = floor((lx + 16.0) * (1.0 / 32.0));
	vec3 x0 = lx - x1 * 32.0;
	vec3 x3 = floor((hx + 16.0) * (1.0 / 32.0));
	vec3 x2 = hx - x3 * 32.0;
	vec3 y1 = floor((ly + 16.0) * (1.0 / 32.0));
	vec3 y0 = ly - y1 * 32.0;
	vec3 y3 = floor((hy + 16.0) * (1.0 / 32.0));
	vec3 y2 = hy - y3 * 32.0;
	vec3 c = floor((x0 * lo.x + y0 * lo.y) * (1.0 / 32.0));
	c = floor((c + x1 * lo.x + y1 * lo.y + x0 * hi.x + y0 * hi.y) * (1.0 / 32.0));
	// Add the centre bias at bit 11 and drop all 12 fractional bits.
	c = floor((c + 2.0 + x2 * lo.x + y2 * lo.y + x1 * hi.x + y1 * hi.y) * 0.25);
	vec3 top = x3 * lo.x + y3 * lo.y + x2 * hi.x + y2 * hi.y;
	return mod(base + c + mod(top, 32.0) * 8.0, 256.0);
}
#if GX_GPU_PLANES != 2
vec3 gxPolygonColor(ivec2 coord) {
	return gxPlane(v_color, v_lowX.xyz, v_highX.xyz, v_lowY.xyz, v_highY.xyz, vec2(coord) - GX_ANCHOR);
}
#endif
#if GX_GPU_PLANES != 1
vec2 gxPolygonTexel(ivec2 coord) {
	return gxPlane(GX_TEXEL.xyx, v_uvDx.xyx, v_uvDx.zwz, v_uvDy.xyx, v_uvDy.zwz, vec2(coord) - GX_ANCHOR).xy;
}
#endif
#endif
