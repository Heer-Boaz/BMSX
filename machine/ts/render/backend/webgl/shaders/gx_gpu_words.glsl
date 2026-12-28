ivec3 gxColor5(vec4 pixel) {
	return ivec3(pixel.rgb * 31.0 + 0.5);
}

int gxWord(vec4 pixel) {
	ivec3 rgb = gxColor5(pixel);
	return rgb.r | (rgb.g << 5) | (rgb.b << 10) | (int(pixel.a) << 15);
}
