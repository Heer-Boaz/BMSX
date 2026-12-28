// GLES2 has eight varying vectors and no flat integers. Emit the four
// base-32 slope digits directly for RGB or UV. Only combined RGB+UV needs
// two digits packed per lane until the fragment stage.
#if GX_GPU_PLANES == 1
varying mediump vec4 v_x0;
varying mediump vec4 v_x1;
varying mediump vec4 v_x2;
varying mediump vec4 v_x3;
varying mediump vec4 v_y0;
varying mediump vec4 v_y1;
varying mediump vec4 v_y2;
varying mediump vec4 v_y3;
#else
varying mediump vec3 v_color;
#if GX_GPU_PLANES == 3
varying mediump vec4 v_lowX;
varying mediump vec4 v_lowY;
varying mediump vec4 v_highX;
varying mediump vec4 v_highY;
varying mediump vec4 v_uvDx;
varying mediump vec4 v_uvDy;
#else
varying mediump vec4 v_anchor;
#if GX_GPU_PLANES == 2
varying mediump vec4 v_xy0;
varying mediump vec4 v_xy1;
varying mediump vec4 v_xy2;
varying mediump vec4 v_xy3;
#else
varying mediump vec4 v_increment;
varying mediump vec4 v_edge;
#endif
#endif
#endif

void gxPlaneDigits(vec4 pair, out vec4 low, out vec4 high) {
	high = floor((pair + 16.0) * (1.0 / 32.0));
	low = pair - high * 32.0;
}

#ifndef GX_GPU_PLANE_VERTEX
#if GX_GPU_PLANES == 4
vec2 gxPolygonTexel(ivec2 coord) {
	vec2 delta = vec2(coord) - v_anchor.xy;
	vec2 phase = step(v_edge.xy, delta) - step(v_edge.zw, -delta);
	return v_anchor.zw + v_increment.xy * delta + v_increment.zw * phase;
}
#else
// Each slope digit is in [-16,15]. With at most 1023 x 511 steps the
// largest sum including carry is below 1800, exact even on Mali-400.
vec3 gxPlane(vec3 base, vec3 x0, vec3 x1, vec3 x2, vec3 x3,
		vec3 y0, vec3 y1, vec3 y2, vec3 y3, vec2 delta) {
	vec2 hi = floor(delta * (1.0 / 32.0));
	vec2 lo = delta - hi * 32.0;
	vec3 c = floor((x0 * lo.x + y0 * lo.y) * (1.0 / 32.0));
	c = floor((c + x1 * lo.x + y1 * lo.y + x0 * hi.x + y0 * hi.y) * (1.0 / 32.0));
	// Add the centre bias at bit 11 and drop all 12 fractional bits.
	c = floor((c + 2.0 + x2 * lo.x + y2 * lo.y + x1 * hi.x + y1 * hi.y) * 0.25);
	vec3 top = x3 * lo.x + y3 * lo.y + x2 * hi.x + y2 * hi.y;
	return mod(base + c + mod(top, 32.0) * 8.0, 256.0);
}
#if GX_GPU_PLANES == 1
vec3 gxPolygonColor(ivec2 coord) {
	return gxPlane(vec3(v_x2.w, v_x3.w, v_y0.w), v_x0.xyz, v_x1.xyz, v_x2.xyz, v_x3.xyz,
		v_y0.xyz, v_y1.xyz, v_y2.xyz, v_y3.xyz, vec2(coord) - vec2(v_x0.w, v_x1.w));
}
#elif GX_GPU_PLANES == 2
vec2 gxPolygonTexel(ivec2 coord) {
	return gxPlane(v_anchor.zwz, v_xy0.xyx, v_xy1.xyx, v_xy2.xyx, v_xy3.xyx,
		v_xy0.zwz, v_xy1.zwz, v_xy2.zwz, v_xy3.zwz, vec2(coord) - v_anchor.xy).xy;
}
#else
vec3 gxPackedPlane(vec3 base, vec4 lx, vec4 hx, vec4 ly, vec4 hy, ivec2 coord) {
	vec4 x0, x1, x2, x3, y0, y1, y2, y3;
	gxPlaneDigits(lx, x0, x1);
	gxPlaneDigits(hx, x2, x3);
	gxPlaneDigits(ly, y0, y1);
	gxPlaneDigits(hy, y2, y3);
	return gxPlane(base, x0.xyz, x1.xyz, x2.xyz, x3.xyz, y0.xyz, y1.xyz, y2.xyz, y3.xyz,
		vec2(coord) - vec2(v_lowX.w, v_lowY.w));
}
vec3 gxPolygonColor(ivec2 coord) {
	return gxPackedPlane(v_color, v_lowX, v_highX, v_lowY, v_highY, coord);
}
vec2 gxPolygonTexel(ivec2 coord) {
	return gxPackedPlane(vec3(v_highX.w, v_highY.w, 0.0), v_uvDx.xyxy, v_uvDx.zwzw,
		v_uvDy.xyxy, v_uvDy.zwzw, coord).xy;
}
#endif
#endif
#endif
