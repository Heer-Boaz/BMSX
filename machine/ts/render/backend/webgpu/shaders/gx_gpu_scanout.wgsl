struct ScanoutUniforms {
	circuit: array<vec4<u32>, 4>,
	interlace: vec4<u32>,
	background: vec4<u32>,
};

override linearSampling: bool = false;
override doubleAlpha: bool = false;
override interlacedField: bool = false;
override gxGpuVramXAddressPeriod: u32;
override gxGpuVramPhysicalWordMask: u32;

@group(0) @binding(0) var<uniform> u: ScanoutUniforms;
@group(0) @binding(1) var u_vram: texture_2d<f32>;
@group(0) @binding(2) var u_sampler: sampler;

@vertex
fn vs_main(@builtin(vertex_index) vertexIndex: u32) -> @builtin(position) vec4<f32> {
	var positions = array<vec2<f32>, 3>(vec2<f32>(-1.0, -3.0), vec2<f32>(3.0, 1.0), vec2<f32>(-1.0, 1.0));
	return vec4<f32>(positions[vertexIndex], 0.0, 1.0);
}

fn rawWordAtAddress(address: u32) -> u32 {
	let wrappedAddress = address & gxGpuVramPhysicalWordMask;
	let rawPixel = textureLoad(u_vram, vec2<i32>(
		i32(wrappedAddress % gxGpuVramXAddressPeriod),
		i32(wrappedAddress / gxGpuVramXAddressPeriod)), 0);
	let lowByte = u32(rawPixel.r * 255.0 + 0.5);
	let highByte = u32(rawPixel.g * 255.0 + 0.5);
	return lowByte | (highByte << 8u);
}

fn rgb555Pixel(word: u32) -> vec4<u32> {
	let color5 = vec3<u32>(word & 0x1fu, (word >> 5u) & 0x1fu, (word >> 10u) & 0x1fu);
	let rgb8 = color5 * vec3<u32>(8u) + color5 / vec3<u32>(4u);
	return vec4<u32>(rgb8, select(0u, 128u, (word & 0x8000u) != 0u));
}

fn circuitPixel(outputX: u32, outputY: u32) -> vec4<u32> {
	if (linearSampling) {
		let sourceX = u.circuit[0].x + outputX - u.circuit[0].z;
		let sourceY = u.circuit[3].x
			+ ((outputY - u.circuit[2].w) >> select(0u, 1u, interlacedField)) * u.circuit[3].y;
		return rgb555Pixel(rawWordAtAddress(sourceY * gxGpuVramXAddressPeriod + sourceX));
	}
	let sourceXNumerator = u.circuit[1].y + (outputX - u.circuit[0].z) * u.circuit[1].w;
	let sourceX = u.circuit[0].x + ((sourceXNumerator * u.circuit[2].y) >> 18u);
	let sourceY = u.circuit[0].y
		+ ((((outputY - u.circuit[0].w) * u.circuit[1].x) >> 18u) * u.circuit[2].x)
		+ u.circuit[1].z;
	return rgb555Pixel(rawWordAtAddress(sourceY * gxGpuVramXAddressPeriod + sourceX));
}

fn outputPixel(outputX: u32, outputY: u32) -> vec4<f32> {
	var pixel = circuitPixel(outputX, outputY);
	if (doubleAlpha) {
		pixel.a = min(pixel.a << 1u, 255u);
	}
	return vec4<f32>(pixel) / 255.0;
}

@fragment
fn fs_circuit(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
	return outputPixel(u32(position.x), u32(position.y));
}

@fragment
fn fs_interlaced_field(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
	let fieldLine = u32(position.y) - u.interlace.w;
	return outputPixel(u32(position.x), u.interlace.z + fieldLine * 2u);
}

@fragment
fn fs_background() -> @location(0) vec4<f32> {
	return vec4<f32>(u.background) / 255.0;
}

@fragment
fn fs_interlaced_weave(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
	let outputY = u32(position.y);
	let field = outputY & 1u;
	let fieldLine = outputY >> 1u;
	let fieldOffset = select(0u, u.interlace.x, field != 0u);
	return textureLoad(u_vram, vec2<i32>(i32(u32(position.x)), i32(fieldOffset + fieldLine)), 0);
}
