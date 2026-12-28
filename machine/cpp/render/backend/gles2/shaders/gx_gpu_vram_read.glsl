// GPUREAD and scanout see the latest pixel without first flushing the
// authoritative draw targets back through the shared base texture.
uniform sampler2D u_vram;
#ifdef GX_GPU_CACHED_TARGETS
uniform sampler2D u_cachedVram0;
uniform sampler2D u_cachedVram1;
uniform ivec4 u_cachedRect0;
uniform ivec4 u_cachedRect1;
#endif

vec4 gxVramPixel(ivec2 coord) {
#ifdef GX_GPU_CACHED_TARGETS
	if (coord.x >= u_cachedRect0.x && coord.y >= u_cachedRect0.y
		&& coord.x < u_cachedRect0.x + u_cachedRect0.z && coord.y < u_cachedRect0.y + u_cachedRect0.w)
		return texture2D(u_cachedVram0, (vec2(coord - u_cachedRect0.xy) + vec2(0.5)) / vec2(u_cachedRect0.zw));
	if (coord.x >= u_cachedRect1.x && coord.y >= u_cachedRect1.y
		&& coord.x < u_cachedRect1.x + u_cachedRect1.z && coord.y < u_cachedRect1.y + u_cachedRect1.w)
		return texture2D(u_cachedVram1, (vec2(coord - u_cachedRect1.xy) + vec2(0.5)) / vec2(u_cachedRect1.zw));
#endif
	return texture2D(u_vram, (vec2(coord) + vec2(0.5))
		/ vec2(float(GX_GPU_VRAM_X_ADDRESS_PERIOD), float(GX_GPU_VRAM_TEXTURE_ROWS)));
}
