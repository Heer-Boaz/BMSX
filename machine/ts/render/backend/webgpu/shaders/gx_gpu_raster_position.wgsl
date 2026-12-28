// WebGPU clips the viewport to the attachment. Place each physical band
// against the allocated target in the vertex stage instead.
fn gxPosition(position: vec2f, placement: vec4u) -> vec4f {
	let p = (position - vec2f(placement.xy)) / vec2f(placement.zw);
	return vec4f(p * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
}
