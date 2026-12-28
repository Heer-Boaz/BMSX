override linearSampling: bool;
override interlaced: bool;
override pitch: u32;
override addressMask: u32;

@group(1) @binding(0) var<uniform> circuits: array<array<vec4u, 4>, 2>;

struct Circuit {
	@builtin(position) position: vec4f,
	@location(0) @interpolate(flat) origin: vec4u,
	@location(1) @interpolate(flat) source: vec4u,
	@location(2) @interpolate(flat) step: vec4u,
	@location(3) @interpolate(flat) field: vec4u,
}

@vertex
fn vs_main(@builtin(vertex_index) vertex: u32, @builtin(instance_index) index: u32) -> Circuit {
	let p = vec2f(f32(vertex & 2u), f32((vertex << 1u) & 2u));
	return Circuit(vec4f(p * 2.0 - vec2f(1.0), 0.0, 1.0),
		circuits[index][0], circuits[index][1], circuits[index][2], circuits[index][3]);
}

@fragment
fn fs_main(circuit: Circuit) -> @location(0) vec4f {
	let x = u32(circuit.position.x);
	var y = u32(circuit.position.y);
	if (interlaced) {
		let field = circuit.field.w;
		y = field + ((max(y, field) - field) & ~1u);
	}
	var sx: u32;
	var sy: u32;
	if (linearSampling) {
		sx = circuit.origin.x + x - circuit.origin.z;
		sy = circuit.field.x + ((y - circuit.step.w) >> select(0u, 1u, interlaced)) * circuit.field.y;
	} else {
		let numerator = circuit.source.y + (x - circuit.origin.z) * circuit.source.w;
		sx = circuit.origin.x + ((numerator * circuit.step.y) >> 18u);
		sy = circuit.origin.y + ((((y - circuit.origin.w) * circuit.source.x) >> 18u) * circuit.step.x) + circuit.source.z;
	}
	let address = (sy * pitch + sx) & addressMask;
	let pixel = gxVramPixel(vec2u(address % pitch, address / pitch));
	let rgb = (pixel.rgb << vec3u(3u)) | (pixel.rgb >> vec3u(2u));
	return vec4f(vec3f(rgb) / 255.0, f32(pixel.a | circuit.field.z));
}
