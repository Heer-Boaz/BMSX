struct TransferUniforms {
	origins: vec4<u32>,
	params: vec4<u32>,
	bounds: array<vec4<u32>, 6>,
};

override gxGpuVramXAddressPeriod: u32;
override gxGpuVramTextureRows: u32;
override cpuUpload: bool;

@group(0) @binding(0) var<uniform> u: TransferUniforms;
@group(0) @binding(1) var u_source: texture_2d<f32>;
@group(0) @binding(2) var u_vram: texture_2d<f32>;

@vertex
fn vs_main(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> @builtin(position) vec4<f32> {
	let bounds = u.bounds[instance];
	let corner = array<u32, 6>(0u, 1u, 2u, 2u, 1u, 3u)[vertex];
	let x = select(bounds.x, bounds.z, (corner & 1u) != 0u);
	let y = select(bounds.y, bounds.w, (corner & 2u) != 0u);
	return vec4<f32>(f32(x) * (2.0 / f32(gxGpuVramXAddressPeriod)) - 1.0, 1.0 - f32(y) * (2.0 / f32(gxGpuVramTextureRows)), 0.0, 1.0);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
	let destination = vec2<u32>(position.xy);
	if ((u.params.w & 2u) != 0u && textureLoad(u_vram, destination, 0).g >= 0.5) { discard; }

	var source = (destination - u.origins.zw + u.origins.xy) & u.params.xy;
	if (cpuUpload) {
		let pixel = source.y * u.params.z + source.x;
		source = vec2<u32>(pixel & u.params.x, pixel / (u.params.x + 1u));
	}
	var bytes = vec2<u32>(textureLoad(u_source, source, 0).rg * 255.0 + 0.5);
	bytes.y |= (u.params.w & 1u) << 7u;
	return vec4<f32>(vec2<f32>(bytes) / 255.0, 0.0, 1.0);
}
