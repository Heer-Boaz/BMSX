@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var<storage, read> payload: array<u32>;
override pitch: u32;

struct Transfer {
	@builtin(position) position: vec4f,
	@location(0) uv: vec2f,
	@location(1) @interpolate(flat) setMask: u32,
}

@vertex
fn vs_main(@location(0) vertex: vec4u, @location(4) placement: vec4u, @location(5) control: vec2u) -> Transfer {
	return Transfer(gxPosition(vec2f(vertex.xy), placement), vec2f(vertex.zw), control.x);
}

@fragment
fn fs_upload(input: Transfer) -> @location(0) vec4f {
	let pixel = u32(input.uv.y) * pitch + u32(input.uv.x);
	let word = payload[pixel >> 1u] >> ((pixel & 1u) << 4u);
	let color = (vec3u(word) >> vec3u(0u, 5u, 10u)) & vec3u(31u);
	return gxPixel(color, ((word >> 15u) & 1u) | input.setMask);
}

@fragment
fn fs_copy(input: Transfer) -> @location(0) vec4f {
	let pixel = textureLoad(source, vec2u(input.uv), 0);
	return vec4f(pixel.rgb, max(pixel.a, f32(input.setMask)));
}
