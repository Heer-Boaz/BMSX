ivec3 gxColor5(vec4 pixel) {
	return ivec3(pixel.rgb * 31.0 + 0.5);
}

vec3 gxDisplayRgb(vec4 pixel) {
	ivec3 color5 = gxColor5(pixel);
	return vec3((color5 << 3) | (color5 >> 2)) * (1.0 / 255.0);
}

int gxWord(vec4 pixel) {
	ivec3 rgb = gxColor5(pixel);
	return rgb.r | (rgb.g << 5) | (rgb.b << 10) | (int(pixel.a) << 15);
}
