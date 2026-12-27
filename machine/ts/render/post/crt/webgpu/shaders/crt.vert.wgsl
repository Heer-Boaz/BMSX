struct CRTUniforms {
	src: vec4<f32>,
	flags0: vec4<f32>,
	flags1: vec4<f32>,
	// w: target pixels per source pixel, 1 or 2.
	params: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: CRTUniforms;

struct VSOut {
	@builtin(position) position: vec4<f32>,
	@location(0) uv: vec2<f32>,
	// The blur taps, a third of a texel from the centre of the fragment's part
	// of its source pixel towards the neighbour on that side: at scale 2 a
	// twelfth of a texel before and after the fragment, at scale 1 a third of a
	// texel after it. Placed here they interpolate exactly; computed per
	// fragment they would drown in fp16 on Mali-400.
	@location(1) nearBefore: vec2<f32>,
	@location(2) nearAfter: vec2<f32>,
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
	out.uv = out.position.xy * vec2<f32>(0.5, -0.5) + vec2<f32>(0.5, 0.5);
	// One grain per output pixel. The nearest sampler repeats the noise tile.
	let targetSize = u.src.xy * u.params.w;
	out.noiseUv = (out.uv * targetSize + vec2<f32>(u.flags0.x, u.params.z)) / vec2<f32>(512.0, 256.0);
	let nearOffset = select(1.0 / 3.0, 1.0 / 12.0, u.params.w == 2.0);
	out.nearBefore = out.uv - u.src.zw * nearOffset;
	out.nearAfter = out.uv + u.src.zw * nearOffset;
	return out;
}
