struct CRTUniforms {
	src: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: CRTUniforms;

struct VSOut {
	@builtin(position) position: vec4<f32>,
	@location(0) uv: vec2<f32>,
	// The blur taps, a twelfth of a texel before and after the fragment: from the
	// centre of a source pixel's half that is a third of a texel towards the
	// neighbour on that side. Placed here they interpolate exactly; computed per
	// fragment they would drown in fp16 on Mali-400.
	@location(1) nearBefore: vec2<f32>,
	@location(2) nearAfter: vec2<f32>,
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
	out.uv = out.position.xy * vec2<f32>(0.5, -0.5) + vec2<f32>(0.5, 0.5);
	out.nearBefore = out.uv - u.src.zw * (1.0 / 12.0);
	out.nearAfter = out.uv + u.src.zw * (1.0 / 12.0);
	return out;
}
