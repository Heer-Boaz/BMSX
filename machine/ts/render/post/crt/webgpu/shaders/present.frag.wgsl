@group(0) @binding(0) var u_texture: texture_2d<f32>;
@group(0) @binding(1) var<uniform> u_view: GxDisplayView;

@fragment
fn main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
	let color = gxSampleDisplay(u_texture, u_view, uv);
	return vec4<f32>(color, 1.0);
}
