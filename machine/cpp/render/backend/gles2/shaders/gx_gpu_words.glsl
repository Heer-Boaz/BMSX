// GLES2's native color datapath is floating point. Keep exact component
// integers in that domain rather than synthesizing integer divide/modulo.
vec3 gxColor5(vec4 pixel) {
	return floor(pixel.rgb * 31.0 + 0.5);
}

// Indexed textures and GPUREAD split RGB5_A1 at green bit 3. Both bytes
// and the power-of-two split are exact in a mediump fragment shader.
vec2 gxRgb5WordBytes(vec4 pixel) {
	vec3 color = gxColor5(pixel);
	float green = color.g * (1.0 / 8.0);
	return vec2(color.r + fract(green) * 256.0, floor(green) + color.b * 4.0 + pixel.a * 128.0);
}
