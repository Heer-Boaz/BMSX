override halfExtent: f32;

// Put the target origin at the centre of an overhanging viewport. The
// native half-pixel is exact and no attachment edge cuts the primitive.
fn gxPosition(position: vec2f, origin: vec2u) -> vec4f {
	let p = position - vec2f(origin);
	return vec4f(p * vec2f(1.0 / halfExtent, -1.0 / halfExtent), 0.0, 1.0);
}
