struct Instance {
	@location(2) x: vec4f,
	@location(3) y: vec4f,
	@location(4) z: vec4f,
	@location(5) origin: vec4f,
	@location(6) color: vec4f,
};
@group(0) @binding(0) var bitmap: texture_2d<f32>;

struct Vertex {
	@builtin(position) position: vec4f,
	@location(0) @interpolate(flat) color: vec4f,
};
struct TexturedVertex {
	@builtin(position) position: vec4f,
	@location(0) @interpolate(flat) color: vec4f,
	@location(1) affine_uv: vec3f,
};

fn clipPosition(instance: Instance, position: vec3f) -> vec4f {
	return mat4x4f(instance.x, instance.y, instance.z, instance.origin) * vec4f(position, 1.0);
}
@vertex fn vertex_main(instance: Instance, @location(0) position: vec3f) -> Vertex {
	return Vertex(clipPosition(instance, position), instance.color);
}
@vertex fn vertex_textured(instance: Instance, @location(0) position: vec3f, @location(1) uv: vec2f) -> TexturedVertex {
	let clip = clipPosition(instance, position);
	// Match the GLES affine interpolator through homogeneous clipping.
	return TexturedVertex(clip, instance.color, vec3f(uv * clip.w, clip.w));
}
fn sampleBitmap(input: TexturedVertex) -> vec4f {
	let size = vec2i(textureDimensions(bitmap));
	let uv = input.affine_uv.xy / input.affine_uv.z;
	let point = clamp(vec2i(uv * vec2f(size)), vec2i(0), size - vec2i(1));
	return textureLoad(bitmap, point, 0);
}
@fragment fn fragment_main(input: Vertex) -> @location(0) vec4f {
	if (input.color.a == 0.0) { discard; }
	return vec4f(input.color.rgb * input.color.a, input.color.a);
}
@fragment fn fragment_textured(input: TexturedVertex) -> @location(0) vec4f {
	let texel = sampleBitmap(input) * input.color;
	if (texel.a == 0.0) { discard; }
	return vec4f(texel.rgb * texel.a, texel.a);
}
@fragment fn fragment_gx_textured(input: TexturedVertex) -> @location(0) vec4f {
	let texel = sampleBitmap(input);
	if (texel.a == 0.0) { discard; }
	let texture5 = vec3u(texel.rgb * 255.0 + 0.5) >> vec3u(3);
	let rgb5 = min((texture5 * vec3u(input.color.rgb)) >> vec3u(7), vec3u(31));
	return vec4f(vec3f((rgb5 << vec3u(3)) | (rgb5 >> vec3u(2))) / 255.0, 1.0);
}
