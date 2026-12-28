// WebGPU has no renderable RGB5_A1. Put each five-bit channel in the
// upper bits of UNORM8. Fixed-function addition and subtraction use
// multiples of eight, so even saturation to 255 leaves only ignored low
// bits. Every sampled source is reduced to five bits before blending.
fn gxColor5(pixel: vec4f) -> vec4u {
	return vec4u(vec3u(pixel.rgb * 255.0 + 0.5) >> vec3u(3u), u32(pixel.a));
}

fn gxPixel(rgb: vec3u, mask: u32) -> vec4f {
	return vec4f(vec3f(rgb) * (8.0 / 255.0), f32(mask));
}

fn gxWord(color: vec4u) -> u32 {
	return color.r | (color.g << 5u) | (color.b << 10u) | (color.a << 15u);
}

fn gxDisplayRGB(rgb: vec3u) -> vec3f {
	return vec3f((rgb << vec3u(3u)) | (rgb >> vec3u(2u))) / 255.0;
}
