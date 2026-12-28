layout(std140) uniform GxGpuDisplay {
	ivec4 u_displayRect;
	int u_displayField;
	int u_displayStride;
};

// Composed RGBA8 is bottom-up. A native GX view instead starts at its
// top-left word, inside a possibly larger RGB5_A1 attachment. Clamp beam
// taps to the picture, not to the storage or adjacent guest pixels.
vec3 gxDisplayPixel(sampler2D source, vec2 uv) {
	bool composed = u_displayRect.z == 0;
	ivec2 size = composed ? textureSize(source, 0) : u_displayRect.zw;
	ivec2 position = clamp(ivec2(uv * vec2(size)), ivec2(0), size - 1);
	if (composed) return texelFetch(source, position, 0).rgb;
	position.y = size.y - 1 - position.y;
	if (u_displayField >= 0) position.y = (max(position.y - u_displayField, 0) >> 1) * u_displayStride;
	return gxDisplayRgb(texelFetch(source, u_displayRect.xy + position, 0));
}
