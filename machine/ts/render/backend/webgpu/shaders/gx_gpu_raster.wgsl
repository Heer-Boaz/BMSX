override xMask: u32;
override yMask: u32;
override textured: bool;
override line: bool;
override planes: u32;
override transparent: bool;

const RAW = 1u;
const DITHER = 2u;
const SPLIT = 4u;
const AVERAGE = 8u;
const QUARTER = 16u;

@group(0) @binding(0) var vram: texture_2d<f32>;

struct Raster {
	@builtin(position) position: vec4f,
	@location(0) @interpolate(flat) color: vec3u,
	@location(1) uv: vec2f,
	@location(2) @interpolate(flat) source: vec4u,
	@location(3) @interpolate(flat) control: vec4u,
	@location(4) @interpolate(flat) window: vec4u,
	@location(5) @interpolate(flat) anchor: vec4u,
	@location(6) @interpolate(flat) colorDx: vec3u,
	@location(7) @interpolate(flat) colorDy: vec3u,
	@location(8) @interpolate(flat) uvStep: vec4u,
	@location(9) @interpolate(flat) edgeX: vec3i,
	@location(10) @interpolate(flat) edgeY: vec3i,
	@location(11) @interpolate(flat) edgeBase: vec3i,
	@location(12) @interpolate(flat) origin: vec2u,
}

@vertex
fn vs_solid(@location(0) position: vec2f, @location(1) color: vec4u,
	@location(4) placement: vec4u, @location(5) control: vec4u) -> Raster {
	var out: Raster;
	out.position = gxPosition(position, placement);
	out.color = color.rgb;
	out.origin = placement.xy;
	out.control = control;
	return out;
}

@vertex
fn vs_line(@location(0) position: vec2i, @location(1) color: vec4u, @location(2) high: vec4i,
	@location(3) low: vec4u, @location(4) placement: vec4u, @location(5) control: vec4u) -> Raster {
	// Conservative native RHI quad. Lines reuse the two flat texture
	// attributes for signed coverage and the three Q12 colour slopes.
	let delta = vec2i(i32(low.x), high.x);
	let horizontal = delta.x > abs(delta.y);
	let endpoint = f32(color.w & 1u);
	let along = select(endpoint, 1.0 - endpoint, !horizontal && delta.y < 0);
	let across = select(-1.0, 2.0, color.w >= 2u);
	let corner = select(vec2f(across, along), vec2f(along, across), horizontal);
	var out: Raster;
	out.position = gxPosition(vec2f(position) + endpoint * vec2f(delta) + corner, placement);
	out.source = vec4u(vec4i(position, delta));
	out.window = vec4u(vec3u(high.yzw * 1024 + vec3i(low.yzw)), 0u);
	out.color = color.rgb;
	out.origin = placement.xy;
	out.control = control;
	return out;
}

@vertex
fn vs_textured(@location(0) position: vec2i, @location(1) color: vec4u, @location(2) uv: vec2f,
	@location(3) source: vec4u, @location(4) placement: vec4u,
	@location(5) control: vec4u, @location(6) window: vec4u) -> Raster {
	var out: Raster;
	out.position = gxPosition(vec2f(position) + vec2f(0.5), placement);
	out.color = color.rgb;
	out.uv = uv + vec2f(0.5);
	out.source = source;
	out.origin = placement.xy;
	out.control = control;
	out.window = window;
	return out;
}

struct Polygon {
	@location(0) position: vec4i,
	@location(1) color: vec4u,
	@location(2) uv: vec4u,
	@location(3) dx: vec4u,
	@location(4) placement: vec4u,
	@location(5) control: vec4u,
	@location(6) window: vec4u,
	@location(7) dy: vec4u,
	@location(10) bc: vec4i,
	@builtin(vertex_index) corner: u32,
}

fn unpackStep(word: vec4u) -> vec3u {
	let high = (word.www >> vec3u(0, 4, 8)) & vec3u(15u);
	return word.xyz | (high << vec3u(16u));
}

fn gxPolygon(p: Polygon) -> Raster {
	var out: Raster;
	let a = p.position.xy;
	let b = p.bc.xy;
	let c = p.bc.zw;
	let lo = min(a, min(b, c));
	let hi = max(a, max(b, c));
	let origin = vec2i(p.placement.xy);
	let end = origin + vec2i(p.placement.zw);
	if (all(lo >= origin) && all(hi < end)) {
		let vertex = select(select(a, b, p.corner == 1u), c, p.corner == 2u);
		out.position = gxPosition(vec2f(vertex) + vec2f(0.5), p.placement);
	} else {
		// Native clipping rounds new vertices to the host subpixel grid.
		// Cover the intersection and test the original integer edges instead.
		let first = max(lo, origin);
		let size = min(hi, end) - first;
		let corner = vec2i(i32(p.corner & 1u), i32(p.corner >> 1u));
		out.position = gxPosition(vec2f(first + 2 * size * corner), p.placement);
		let x = vec3i(a.x, b.x, c.x);
		let y = vec3i(a.y, b.y, c.y);
		let dx = x.yzx - x;
		let dy = y.yzx - y;
		let inclusive = (dy < vec3i(0)) | ((dy == vec3i(0)) & (dx > vec3i(0)));
		out.edgeX = -dy;
		out.edgeY = dx;
		out.edgeBase = x * dy - y * dx - select(vec3i(1), vec3i(0), inclusive);
	}
	out.color = p.color.rgb;
	out.anchor = vec4u(vec2u(p.position.zw), p.uv.xy & vec2u(255u));
	out.source = vec4u((p.uv.xy >> vec2u(8u)) * vec2u(64, 256), p.uv.zw);
	out.origin = p.placement.xy;
	out.control = p.control;
	out.window = p.window;
	return out;
}

@vertex
fn vs_color(p: Polygon) -> Raster {
	var out = gxPolygon(p);
	out.colorDx = unpackStep(p.dx);
	out.colorDy = unpackStep(p.dy);
	return out;
}

@vertex
fn vs_uv(p: Polygon) -> Raster {
	var out = gxPolygon(p);
	out.uvStep = vec4u(unpackStep(p.dx).xy, unpackStep(p.dy).xy);
	return out;
}

@vertex
fn vs_shaded_texture(p: Polygon, @location(8) low: vec4u, @location(9) high: vec2u) -> Raster {
	var out = gxPolygon(p);
	out.colorDx = unpackStep(p.dx);
	out.colorDy = unpackStep(p.dy);
	out.uvStep = vec4u(unpackStep(vec4u(low.xy, 0u, high.x)).xy, unpackStep(vec4u(low.zw, 0u, high.y)).xy);
	return out;
}

fn gxSample(coord: vec2u) -> vec4u {
	return gxColor5(textureLoad(vram, coord & vec2u(xMask, yMask), 0));
}

fn gxTexel(input: Raster, texel: vec2u) -> vec4u {
	let uv = (texel & input.window.xy) | input.window.zw;
	let page = input.source.xy;
	let textureMode = input.control.z;
	if (textureMode == 2u) { return gxSample(page + uv); }
	let wordX = uv.x >> (2u - textureMode);
	let word = gxWord(gxSample(page + vec2u(wordX, uv.y)));
	let shift = (uv.x << (2u + textureMode)) & 15u;
	let index = (word >> shift) & select(15u, 255u, textureMode == 1u);
	return gxSample(input.source.zw + vec2u(index, 0u));
}

fn rgb8ToRgb5(rgb8: vec3u, coord: vec2u, flags: u32) -> vec3u {
	var rgb = rgb8;
	if ((flags & DITHER) != 0u) {
		let xy = coord.x ^ coord.y;
		let offset = ((xy & 1u) << 2u) | ((coord.y & 1u) << 1u) | ((xy >> 1u) & 1u);
		rgb += vec3u(offset);
	}
	return min(rgb >> vec3u(3u), vec3u(31u));
}

@fragment
fn fs_main(input: Raster) -> @location(0) vec4f {
	let coord = vec2u(input.position.xy) + input.origin;
	let flags = input.control.w;
	if (planes != 0u && any(input.edgeX * i32(coord.x) + input.edgeY * i32(coord.y) + input.edgeBase < vec3i(0))) { discard; }
	if ((coord.y & 1u) == input.control.y) { discard; }
	var rgb: vec3u;
	var mask = 0u;
	// Unsigned products wrap at 32 bits; only the 20-bit GX sum is visible.
	let offset = coord - input.anchor.xy;
	var color = input.color;
	if ((planes & 1u) != 0u) {
		let step = offset.x * input.colorDx + offset.y * input.colorDy + vec3u(2048u);
		color = (color + (step >> vec3u(12u))) & vec3u(255u);
	}
	if (textured) {
		var texel: vec2u;
		if ((planes & 2u) != 0u) {
			let step = offset.x * input.uvStep.xy + offset.y * input.uvStep.zw + vec2u(2048u);
			texel = (input.anchor.zw + (step >> vec2u(12u))) & vec2u(255u);
		} else {
			texel = vec2u(vec2i(floor(input.uv)));
		}
		let sample = gxTexel(input, texel);
		if (all(sample == vec4u(0u))) { discard; }
		mask = sample.a;
		if ((flags & SPLIT) != 0u && ((mask != 0u) != transparent)) { discard; }
		rgb = sample.rgb;
		if ((flags & RAW) == 0u) {
			rgb = rgb8ToRgb5((rgb * color) >> vec3u(4u), coord, flags);
		}
	} else if (line) {
		// Inverted DDA minor-axis division. Only the positive half-pixel
		// tie is covered (Y advances; X holds).
		let segment = vec4i(input.source);
		var p = vec2i(coord) - segment.xy;
		var extent = abs(segment.zw);
		if (segment.w < 0) { p.y = -p.y; }
		if (extent.x + extent.y == 0) { extent.y = 1; }
		let steps = max(extent.x, extent.y);
		let edge = 2 * (extent.x * p.y - extent.y * p.x);
		if (edge <= -steps || edge > steps) { discard; }
		let k = select(p.y, p.x, extent.x > extent.y);
		let delta = (k * vec3i(input.window.xyz) + vec3i(2048)) >> vec3u(12u);
		rgb = rgb8ToRgb5(vec3u(vec3i(input.color) + delta), coord, flags);
	} else {
		rgb = rgb8ToRgb5(color, coord, flags);
	}
	let blend = !textured || mask != 0u;
	if ((flags & AVERAGE) != 0u && blend) {
		rgb = (rgb + gxSample(coord).rgb) >> vec3u(1u);
	} else if ((flags & QUARTER) != 0u && blend) {
		rgb >>= vec3u(2u);
	}
	return gxPixel(rgb, mask | input.control.x);
}
