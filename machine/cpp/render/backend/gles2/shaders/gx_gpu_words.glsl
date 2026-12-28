ivec3 gxColor5(vec4 pixel) {
	return ivec3(pixel.rgb * 31.0 + 0.5);
}

// Indexed textures and GPUREAD interpret the renderable pixel as a pair
// of little-endian bytes. Keep them separate on mediump fragment hardware.
ivec2 gxRgb5WordBytes(vec4 pixel) {
	ivec3 color = gxColor5(pixel);
	return ivec2(color.r + (color.g - (color.g / 8) * 8) * 32,
		color.g / 8 + color.b * 4 + int(pixel.a) * 128);
}
