// Symmetric around zero: the viewport handles placement in the target.
vec4 gxRasterPosition(vec2 position) {
	return vec4(position * (2.0 / float(GX_GPU_RASTER_VIEWPORT_EXTENT)), 0.0, 1.0);
}
