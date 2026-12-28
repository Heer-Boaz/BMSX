// rowStep 0: a composited RGBA8 image. Otherwise origin is the first
// visible RGB5 texel and extent the logical (not allocated) display size.
struct GxDisplayView {
	origin: vec2u,
	extent: vec2u,
	rowStep: u32,
	field: u32,
}

fn gxDisplayTexel(image: texture_2d<f32>, view: GxDisplayView, pixel: vec2u) -> vec4f {
	var y = pixel.y;
	// Field 1 also owns output row zero. A progressive view has no field.
	if (view.field < 2u) {
		y = (max(y, view.field) - view.field) >> 1u;
	}
	return textureLoad(image, view.origin + vec2u(pixel.x, y * view.rowStep), 0);
}

fn gxDisplayColor(image: texture_2d<f32>, view: GxDisplayView, pixel: vec2u) -> vec3f {
	if (view.rowStep == 0u) {
		return textureLoad(image, pixel, 0).rgb;
	}
	return gxDisplayRGB(gxColor5(gxDisplayTexel(image, view, pixel)).rgb);
}

fn gxSampleDisplay(image: texture_2d<f32>, view: GxDisplayView, uv: vec2f) -> vec3f {
	// Clamp CRT neighbours to the visible window, never to VFB padding.
	// Use the same nearest-texel tie rule for composed and native images.
	let size = select(textureDimensions(image), view.extent, view.rowStep != 0u);
	let coord = min(vec2u(max(uv, vec2f(0.0)) * vec2f(size)), size - vec2u(1u));
	return gxDisplayColor(image, view, coord);
}
