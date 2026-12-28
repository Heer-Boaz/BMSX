@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var<uniform> view: GxDisplayView;

@fragment
fn field(@builtin(position) position: vec4f) -> @location(0) vec4f {
	return gxDisplayTexel(source, view, vec2u(position.xy));
}

@fragment
fn rgb(@builtin(position) position: vec4f) -> @location(0) vec4f {
	return vec4f(gxDisplayColor(source, view, vec2u(position.xy)), 1.0);
}
