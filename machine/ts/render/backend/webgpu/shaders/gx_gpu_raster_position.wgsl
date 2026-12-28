// Use the attachment's own viewport. WebKit rejects a render pass whose
// viewport starts outside it. Keep the half-pixel exact up to perspective division.
fn gxPosition(position: vec2f, placement: vec4u) -> vec4f {
	let size = vec2f(placement.zw);
	let p = (position - vec2f(placement.xy)) * 2.0 - size;
	return vec4f(p * vec2f(size.y, -size.x), 0.0, size.x * size.y);
}
