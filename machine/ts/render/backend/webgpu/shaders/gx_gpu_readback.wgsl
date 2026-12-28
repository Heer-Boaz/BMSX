struct Readback {
	origin: vec2u,
	extent: vec2u,
	mask: vec2u,
}

@group(1) @binding(0) var<uniform> request: Readback;
@group(1) @binding(1) var<storage, read_write> destination: array<u32>;

@compute @workgroup_size(8, 8)
fn pack(@builtin(global_invocation_id) id: vec3u) {
	let width = request.extent.x;
	let row = id.y;
	// At odd widths, the final pair on each even row takes its high
	// half from the next row. No row padding reaches the read port.
	let x = (id.x << 1u) + (row & width & 1u);
	if (x >= width || row >= request.extent.y) { return; }
	let first = vec2u(x, row);
	let second = select(vec2u(x + 1u, row), vec2u(0u, row + 1u), x + 1u == width);
	let lo = gxWord(gxVramPixel((request.origin + first) & request.mask));
	let hi = gxWord(gxVramPixel((request.origin + second) & request.mask));
	destination[(row * width + x) >> 1u] = lo | (hi << 16u);
}
