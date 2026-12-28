override xMask: u32;
override yMask: u32;
override textured: bool;
override textureMode: u32;
override raw: bool;
override dither: bool;
override interlaced: bool;
override checkMask: bool;
override split: bool;
override transparent: bool;
override average: bool;
override quarter: bool;

@group(0) @binding(0) var vram: texture_2d<f32>;

struct Raster {
	@builtin(position) position: vec4f,
	@location(0) color: vec3f,
	@location(1) uv: vec2f,
	@location(2) @interpolate(flat) source: vec4u,
	@location(3) @interpolate(flat) control: vec4u,
	@location(4) @interpolate(flat) window: vec4u,
}

@vertex
fn vs_solid(@location(0) position: vec2f, @location(1) color: vec4u,
	@location(4) placement: vec4u, @location(5) control: vec4u) -> Raster {
	var out: Raster;
	out.position = gxPosition(position, placement);
	out.color = vec3f(color.rgb) + vec3f(0.5 + 1.0 / 8192.0);
	out.control = vec4u(placement.xy, control.xy);
	return out;
}

@vertex
fn vs_textured(@location(0) position: vec2i, @location(1) color: vec4u, @location(2) uv: vec4i,
	@location(3) source: vec4u, @location(4) placement: vec4u,
	@location(5) control: vec4u, @location(6) window: vec4u) -> Raster {
	var out: Raster;
	out.position = gxPosition(vec2f(position) + vec2f(0.5), placement);
	out.color = vec3f(color.rgb) + vec3f(0.5 + 1.0 / 8192.0);
	// The Q12 residual is exact at pixel centres. Bias by half a step
	// to keep an integral texture address on the same side of an FP tie.
	out.uv = vec2f(uv.xy) + vec2f(uv.zw) / 4096.0 + vec2f(1.0 / 8192.0);
	out.source = source;
	out.control = vec4u(placement.xy, control.xy);
	out.window = window;
	return out;
}

fn gxSample(coord: vec2u) -> vec4u {
	return gxColor5(textureLoad(vram, coord & vec2u(xMask, yMask), 0));
}

fn gxTexel(input: Raster) -> vec4u {
	let uv = (vec2u(vec2i(floor(input.uv))) & input.window.xy) | input.window.zw;
	let page = input.source.xy;
	if (textureMode == 2u) { return gxSample(page + uv); }
	let wordX = uv.x >> (2u - textureMode);
	let word = gxWord(gxSample(page + vec2u(wordX, uv.y)));
	let shift = (uv.x << (2u + textureMode)) & 15u;
	let index = (word >> shift) & select(15u, 255u, textureMode == 1u);
	return gxSample(input.source.zw + vec2u(index, 0u));
}

fn rgb8ToRgb5(rgb8: vec3u, coord: vec2u) -> vec3u {
	var rgb = rgb8;
	if (dither) {
		let xy = coord.x ^ coord.y;
		let offset = ((xy & 1u) << 2u) | ((coord.y & 1u) << 1u) | ((xy >> 1u) & 1u);
		rgb += vec3u(offset);
	}
	return min(rgb >> vec3u(3u), vec3u(31u));
}

@fragment
fn fs_main(input: Raster) -> @location(0) vec4f {
	let coord = vec2u(input.position.xy) + input.control.xy;
	if (interlaced && (coord.y & 1u) == input.control.w) { discard; }
	var rgb: vec3u;
	var mask = 0u;
	if (textured) {
		let sample = gxTexel(input);
		if (all(sample == vec4u(0u))) { discard; }
		mask = sample.a;
		if (split && ((mask != 0u) != transparent)) { discard; }
		rgb = sample.rgb;
		if (!raw) {
			rgb = rgb8ToRgb5((rgb * vec3u(input.color)) >> vec3u(4u), coord);
		}
	} else {
		rgb = rgb8ToRgb5(vec3u(input.color), coord);
	}
	let blend = !textured || mask != 0u;
	if (average && (checkMask || blend)) {
		let dst = gxSample(coord);
		if (checkMask && dst.a != 0u) { discard; }
		if (blend) { rgb = (rgb + dst.rgb) >> vec3u(1u); }
	} else if (quarter && blend) {
		rgb >>= vec3u(2u);
	}
	return gxPixel(rgb, mask | input.control.z);
}
