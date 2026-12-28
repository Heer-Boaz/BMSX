struct CRTUniforms {
	resolution: vec2<f32>,
	srcTexelX: f32,
	enableNoise: f32,
	noiseOffset: vec2<f32>,
};

@group(0) @binding(0) var<uniform> u: CRTUniforms;

struct VSOut {
	@builtin(position) position: vec4<f32>,
	@location(0) uv: vec2<f32>,
	@location(1) left: vec2<f32>,
	@location(2) right: vec2<f32>,
	@location(3) noiseUv: vec2<f32>,
};

@vertex
fn main(@builtin(vertex_index) vertexIndex: u32) -> VSOut {
	var positions = array<vec2<f32>, 3>(
		vec2<f32>(-1.0, -3.0),
		vec2<f32>(3.0, 1.0),
		vec2<f32>(-1.0, 1.0),
	);
	var out: VSOut;
	out.position = vec4<f32>(positions[vertexIndex], 0.0, 1.0);
	let dx = vec2<f32>(u.srcTexelX, 0.0);
	out.uv = out.position.xy * vec2<f32>(0.5, -0.5) + vec2<f32>(0.5, 0.5);
	out.left = out.uv - dx;
	out.right = out.uv + dx;
	out.noiseUv = (out.uv * u.resolution + u.noiseOffset) / vec2<f32>(512.0, 256.0);
	return out;
}
