// Normalized progressive UVs pass through. Bob addresses whole field rows
// before applying the native stride and offset, also at the top half-line.
#ifdef BMSX_DISPLAY_VIEW
uniform vec4 u_display; // stride, first row centre, inverse native height, progressive
#endif
vec3 gxDisplayPixel(sampler2D source, vec2 uv) {
#ifdef BMSX_DISPLAY_VIEW
	uv.y = uv.y * u_display.w + (max(0.0, floor(uv.y)) * u_display.x + u_display.y) * u_display.z;
#endif
#if defined(BMSX_DISPLAY_VIEW) && !defined(BMSX_CRT_MALI)
	// A byte difference changes the device LUT. Only the analog CRT
	// signal on the Mali-400 consumes the normalized RGB5 taps directly.
	vec4 pixel = texture2D(source, uv);
	return u_display.z != 0.0 ? gxDisplayRgb(pixel) : pixel.rgb;
#else
	return texture2D(source, uv).rgb;
#endif
}
