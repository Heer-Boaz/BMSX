@group(0) @binding(0) var base: texture_2d<f32>;
@group(0) @binding(1) var owner0: texture_2d<f32>;
@group(0) @binding(2) var owner1: texture_2d<f32>;
@group(0) @binding(3) var<uniform> bounds: array<vec4u, 2>;

fn gxVramPixel(coord: vec2u) -> vec4u {
	if (all(coord >= bounds[0].xy) && all(coord < bounds[0].zw)) {
		return gxColor5(textureLoad(owner0, coord - bounds[0].xy, 0));
	}
	if (all(coord >= bounds[1].xy) && all(coord < bounds[1].zw)) {
		return gxColor5(textureLoad(owner1, coord - bounds[1].xy, 0));
	}
	return gxColor5(textureLoad(base, coord, 0));
}
