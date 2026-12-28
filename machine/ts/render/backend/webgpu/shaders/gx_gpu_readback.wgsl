struct Readback {
	origin: vec2u,
	extent: vec2u,
	mask: vec2u,
}

@group(1) @binding(0) var<uniform> request: Readback;
@group(1) @binding(1) var<storage, read_write> destination: array<u32>;

@compute @workgroup_size(8, 8)
fn pack(@builtin(global_invocation_id) id: vec3u) {
	let offset = vec2u(id.x << 1u, id.y);
	if (any(offset >= request.extent)) { return; }
	// Physical word pairs never straddle a VRAM scanline.
	let first = (request.origin + offset) & request.mask;
	let lo = gxWord(gxVramPixel(first));
	let hi = gxWord(gxVramPixel(first + vec2u(1u, 0u)));
	destination[id.y * (request.extent.x >> 1u) + id.x] = lo | (hi << 16u);
}
