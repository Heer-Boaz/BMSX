// When a VFB supplies the display, always expand RGB5 to the same bytes
// as PCRTC composition. In particular a one-byte error can change the LUT.
#ifdef BMSX_DISPLAY_VIEW
uniform vec3 u_display; // field row step, first row centre, inverse native height
#endif
vec3 gxDisplayPixel(sampler2D source, vec2 uv) {
#ifdef BMSX_DISPLAY_VIEW
	if (u_display.x > 0.0)
		uv.y = (max(0.0, floor(uv.y)) * u_display.x + u_display.y) * u_display.z;
	vec4 pixel = texture2D(source, uv);
	return u_display.z != 0.0 ? gxDisplayRgb(pixel) : pixel.rgb;
#else
	return texture2D(source, uv).rgb;
#endif
}
