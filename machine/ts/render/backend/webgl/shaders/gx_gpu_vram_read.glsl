uniform highp sampler2D u_vram;
uniform highp sampler2D u_cached0;
uniform highp sampler2D u_cached1;
uniform ivec4 u_cachedRect0;
uniform ivec4 u_cachedRect1;

vec4 gxVramPixel(ivec2 coord) {
	if (all(greaterThanEqual(coord, u_cachedRect0.xy)) && all(lessThan(coord, u_cachedRect0.zw)))
		return texelFetch(u_cached0, coord - u_cachedRect0.xy, 0);
	if (all(greaterThanEqual(coord, u_cachedRect1.xy)) && all(lessThan(coord, u_cachedRect1.zw)))
		return texelFetch(u_cached1, coord - u_cachedRect1.xy, 0);
	return texelFetch(u_vram, coord, 0);
}
