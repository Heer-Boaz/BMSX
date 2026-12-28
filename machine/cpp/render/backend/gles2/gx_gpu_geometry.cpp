#include "render/backend/gles2/gx_gpu_geometry.h"

#include "render/backend/gx_gpu_render_rules.h"

#include <type_traits>

namespace bmsx {
namespace {

// RGB5_A1 exposes the source STP and destination protection bit directly
// to the blend unit. A checked average needs both a fractional coefficient
// and destination alpha; GLES2 has no factor for that product.
GxGpuRenderMode selectRenderMode(u32 mode, bool textured, u32 maskBitMode) {
#if defined(BMSX_PLATFORM_SNESMINI)
	const bool shaderAverage = gxGpuMaskBitCheckBeforeDraw(maskBitMode);
#else
	// Half-sum tie rounding is driver-dependent on normalized targets.
	constexpr bool shaderAverage = true;
#endif
	if (mode == 0u && shaderAverage) return GxGpuRenderMode::ShaderBlend;
	if (!textured) return GxGpuRenderMode::Hardware;
	// Add and quarter-add use STP as the destination coefficient. Reverse
	// subtraction needs two equations; a forced mask overwrites STP; mask
	// checking already needs a destination-dependent coefficient.
	if ((mode == 1u || mode == 3u) && !gxGpuMaskBitSetWhileDrawing(maskBitMode)
		&& !gxGpuMaskBitCheckBeforeDraw(maskBitMode)) return GxGpuRenderMode::Hardware;
	return GxGpuRenderMode::TwoPass;
}

GxGpuBatchState classifyDraw(const GxGpuCommandStorage& commands, u32 index) {
	GxGpuBatchState state{};
	state.yAddressWord = commands.commandVramYAddressExtensionWord[index];
	state.skippedLineParity = commands.commandSkippedLineParity[index];
	const auto kind = commands.commandKind[index];
	if (kind == GX_GPU_COMMAND_FILL_RECTANGLE) {
		state.bottomRight = (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u) | ((GX_GPU_VRAM_Y_ADDRESS_PERIOD - 1u) << 10u);
		return state;
	}

	state.topLeft = commands.commandDrawingAreaTopLeftWord[index];
	state.bottomRight = commands.commandDrawingAreaBottomRightWord[index];
	state.maskBitMode = commands.commandMaskBitModeWord[index];
	const u32 mode = commands.commandDrawModeWord[index];
	const u32 opcode = commands.commandOpcode[index];
	const bool line = kind == GX_GPU_COMMAND_DRAW_LINE || kind == GX_GPU_COMMAND_DRAW_POLYLINE;
	const bool textured = !line && gxGpuCommandTextureEnabled(opcode);
	if (gxGpuCommandSemiTransparencyEnabled(opcode)) {
		state.blendMode = gxGpuDrawModeTransparencyMode(mode);
		state.renderMode = selectRenderMode(state.blendMode, textured, state.maskBitMode);
	}
	if (line) {
		state.dither = gxGpuDrawModeDitherEnabled(mode);
		return state;
	}
	const bool polygon = kind == GX_GPU_COMMAND_DRAW_POLYGON;
	state.dither = polygon && gxGpuDitheredPolygon(mode, opcode);
	if (!textured) return state;

	state.textureWindow = commands.commandTextureWindowWord[index];
	state.textureMode = std::min(gxGpuDrawModeTextureMode(mode), 2u);
	state.material = GxGpuMaterial::Textured;
	// 128 is unit gain: the dither offset cannot cross a 5-bit boundary.
	state.rawTexture = gxGpuCommandRawTextureEnabled(opcode) || ((!polygon || !gxGpuCommandGouraud(opcode))
		&& (commands.words[commands.commandWordStart[index]] & 0x00ffffffu) == 0x00808080u);
	if (state.rawTexture) state.dither = false;
	return state;
}

struct DrawVertex {
	i32 x, y;
	u32 color;
	u32 uv;
};

// A sampled destination can touch a previous cell without reading any
// of its written words (e.g. adjacent translucent strips). Refine those
// candidates using the physical columns and rows already drawn. Build the
// two masks only on a cell hit, visiting each admitted rectangle once.
struct SampledDestination {
	using Axis = std::array<u64, GX_GPU_VRAM_X_ADDRESS_PERIOD / 64u>;
	Axis columns{}, rows{};
	u32 first = 0, next = 0;

	static bool visit(Axis& axis, u32 low, u32 end, u32 addressMask, bool write) {
		for (u32 base = low & ~63u; base < end; base += 64u) {
			const auto span = GxGpuVramCells::span(std::max(low, base) - base, std::min(end - base, 64u));
			u64& words = axis[(base & addressMask) >> 6u];
			if (write) words |= span;
			else if (words & span) return true;
		}
		return false;
	}

	bool overlaps(const GxGpuGeometry& geometry, const GxGpuVramCopyRect& draw, u32 rowMask) {
		// Common feedback needs no projection. A cell hit guarantees at
		// least one earlier draw; disjoint logical bands can still alias.
		if (gxGpuPhysicalVramRectsOverlap(geometry.bounds[geometry.primitiveCount - 1u], draw)) return true;
		constexpr u32 xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u;
		for (; next < geometry.primitiveCount; ++next) {
			const auto& bounds = geometry.bounds[next];
			visit(columns, bounds.left, bounds.right, xMask, true);
			visit(rows, bounds.top, bounds.bottom, rowMask, true);
		}
		return visit(rows, draw.top, draw.bottom, rowMask, false) && visit(columns, draw.left, draw.right, xMask, false);
	}

	void clear(u32 start) {
		if (first != next) { columns = {}; rows = {}; }
		first = next = start;
	}
};

struct Emitter {
	GxGpuGeometry& geometry;
	const u32 rowMask;
	const bool coherentFetch;
	GxGpuDirtyRegions writes{};
	SampledDestination destination{};
	GxGpuBatchState state{};
	GxGpuVramCopyRect clip{};
	GxGpuTextureSource source{};
	u32 primitiveLimit = GxGpuGeometry::kCapacity;

	u16* admit(const GxGpuVramCopyRect& draw, u32 count, const GxGpuTextureRead& read = {}, u32 fillWord = 0u) {
		const bool textured = state.material != GxGpuMaterial::Solid;
		const auto damage = GxGpuVramCells::rectangle(draw.left, draw.top, draw.right, draw.bottom, rowMask);
		bool barrier = false;
		if (textured) {
			barrier = writes.overlaps(read.texels()) || (read.clutCount && writes.overlaps(read.palette()));
			geometry.reads[geometry.primitiveCount] = read;
		}
		// Only sampled destinations need an ordering barrier. Coherent
		// framebuffer fetch and fixed blending see the preceding fragment.
		if (!barrier && state.renderMode == GxGpuRenderMode::ShaderBlend && !coherentFetch)
			barrier = writes.overlaps(damage) && destination.overlaps(geometry, draw, rowMask);
		if (barrier) {
			writes.clear();
			destination.clear(geometry.primitiveCount);
		}
		writes.mark(damage);

		GxGpuPrimitiveBatch* batch = geometry.batchCount ? &geometry.batches[geometry.batchCount - 1u] : nullptr;
		// Keep opaque and transparent passes ordered at overlapping texels.
		// A pass boundary alone does not require a new sampler snapshot.
		// Logical bands draw in ascending order, so split inverted aliases.
		if (!batch || barrier || batch->state.material == GxGpuMaterial::Transfer || state != batch->state ||
			batch->bounds.bottom - draw.top > static_cast<i32>(rowMask + 1u) ||
			(state.renderMode == GxGpuRenderMode::TwoPass && gxGpuPhysicalVramRectsOverlap(batch->bounds, draw))) {
			batch = &geometry.batches[geometry.batchCount++];
			// Indices address the whole packed stream. When a textured run
			// follows an odd number of solid vertices, bias its attributes
			// by 12 bytes instead of padding the stream or rebasing each draw.
			const u8 offset = textured ? geometry.vertexBytes % sizeof(GxGpuTexturedVertex) : 0u;
			*batch = {state, draw, static_cast<u16>(geometry.primitiveCount), 0u, geometry.indexCount, 0u,
				fillWord, {static_cast<u16>(fillWord ? count : 0u)}, offset, barrier};
		} else {
			// GP0(02) may clear in horizontal or vertical strips. Require a
			// filled rectangle after every join, not just equal total area.
			// Clear to the first color, then draw any different-color suffix.
			if (batch->clearIndices) {
				const auto& b = batch->bounds;
				const bool vertical = b.left == draw.left && b.right == draw.right && b.top <= draw.bottom && draw.top <= b.bottom;
				const bool horizontal = b.top == draw.top && b.bottom == draw.bottom && b.left <= draw.right && draw.left <= b.right;
				if (!fillWord || !(vertical || horizontal)) batch->clearIndices = 0;
				else if (batch->clearIndices == batch->indexCount && batch->clearWord == fillWord)
					batch->clearIndices += count;
			}
			includeGxGpuVramCopyRect(batch->bounds, draw);
		}
		geometry.bounds[geometry.primitiveCount++] = draw;
		++batch->primitiveCount;
		batch->indexCount += count;
		auto* indices = geometry.indices.data() + geometry.indexCount;
		geometry.indexCount += count;
		return indices;
	}

	template<class Vertex>
	Vertex* appendQuad(u16* indices) {
		gxGpuWriteQuadIndices(indices, geometry.vertexBytes / sizeof(Vertex));
		auto* out = reinterpret_cast<Vertex*>(geometry.vertices.data() + geometry.vertexBytes);
		geometry.vertexBytes += 4u * sizeof(Vertex);
		return out;
	}

	template<class Vertex>
	void appendTriangle(u16* indices, Vertex a, Vertex b, Vertex c, bool secondHalf) {
		const u32 base = geometry.vertexBytes / sizeof(Vertex);
		auto* out = reinterpret_cast<Vertex*>(geometry.vertices.data() + geometry.vertexBytes);
		// Each half is admitted independently. Its shared edge is reusable
		// only when raster shift and the two Q12 UV corrections also agree.
		bool shared = secondHalf && out[-1].x == a.x && out[-1].y == a.y;
		if constexpr (std::is_same_v<Vertex, GxGpuTexturedVertex>) {
			shared = shared && out[-1].du == a.du && out[-1].dv == a.dv && out[-2].du == b.du && out[-2].dv == b.dv;
		}
		if (shared) {
			indices[0] = base - 1; indices[1] = base - 2; indices[2] = base;
			out[0] = c;
			geometry.vertexBytes += sizeof(Vertex);
		} else {
			indices[0] = base; indices[1] = base + 1; indices[2] = base + 2;
			out[0] = a; out[1] = b; out[2] = c;
			geometry.vertexBytes += 3u * sizeof(Vertex);
		}
	}

	// Project an inclusive UV interval onto physical cells, not onto a
	// bounding box. U/V wrap at 256 before E2 replaces individual bits.
	// Combining the two halves for each replaced bit also handles windows
	// with holes, independently of sprite length or direction.
	static u32 textureAxis(i32 low, i32 high, u32 shift, u32 andBits, u32 orBits) {
		const u32 period = 256u >> shift;
		const u32 first = (static_cast<u32>(low) & 255u) >> shift;
		const u32 n = std::min(period, static_cast<u32>((high >> shift) - (low >> shift) + 1));
		const u32 span = ((1u << n) - 1u) << first;
		u32 cells = (span | (span >> period)) & ((1u << period) - 1u);
		constexpr u32 halves[] = {0x5555u, 0x3333u, 0x0f0fu, 0x00ffu};
		for (u32 mask = (~andBits & 255u) >> shift; mask; mask &= mask - 1u) {
			const u32 bit = std::countr_zero(mask);
			cells = (cells | (cells >> (1u << bit))) & halves[bit];
		}
		return cells << (orBits >> shift);
	}

	GxGpuTextureRead textureRead(i32 u0, i32 v0, i32 u1, i32 v1) const {
		constexpr u32 shift = GxGpuVramCells::kShift;
		const u32 window = state.textureWindow;
		const u32 columns = textureAxis(u0, u1, shift + gxGpuTextureWordShift(state.textureMode),
			gxGpuTextureWindowAndX(window), gxGpuTextureWindowOrX(window));
		const u32 rows = textureAxis(v0, v1, shift, gxGpuTextureWindowAndY(window), gxGpuTextureWindowOrY(window));
		const u32 clutWidth = state.textureMode == GX_GPU_TEXTURE_MODE_PALETTE4 ? GX_GPU_CLUT_4BIT_WORDS
			: state.textureMode == GX_GPU_TEXTURE_MODE_PALETTE8 ? GX_GPU_CLUT_8BIT_WORDS : 0u;
		return {std::rotl(static_cast<u64>(columns), source.pageX >> shift), static_cast<u16>(rows),
			static_cast<u8>((source.pageY & rowMask) >> shift), static_cast<u8>((source.clutY & rowMask) >> shift),
			static_cast<u8>(source.clutX >> shift), static_cast<u8>(clutWidth >> shift)};
	}

	void solidRectangle(const GxGpuVramCopyRect& draw, u32 color, bool fill = false) {
		const f32 left = draw.left, top = draw.top, right = draw.right, bottom = draw.bottom;
		auto* out = appendQuad<GxGpuSolidVertex>(admit(draw, 6u, {}, fill ? color : 0u));
		out[0] = {left, top, color};
		out[1] = {right, top, color};
		out[2] = {left, bottom, color};
		out[3] = {right, bottom, color};
	}

	void fill(const u32* words) {
		const u32 width = gxGpuFillWidth(words[2]);
		u32 y = gxGpuTransferY(words[1], state.yAddressWord);
		for (u32 height = gxGpuFillHeight(words[2]); height;) {
			const u32 rows = gxGpuVramWrappedHeight(y, height, state.yAddressWord, rowMask);
			u32 x = gxGpuFillX(words[1]);
			for (u32 remaining = width; remaining;) {
				const u32 columns = gxGpuVramWrappedWidth(x, remaining);
				solidRectangle({static_cast<i32>(x), static_cast<i32>(y),
					static_cast<i32>(x + columns), static_cast<i32>(y + rows)}, words[0],
					state.skippedLineParity == GX_GPU_SKIPPED_LINE_NONE);
				x = 0u;
				remaining -= columns;
			}
			y = gxGpuVramYAddress(y + rows, state.yAddressWord);
			height -= rows;
		}
	}

	void rectangle(DrawVertex a, i32 width, i32 height, u32 mode) {
		a.x = gxGpuSigned11(a.x);
		a.y = gxGpuSigned11(a.y);
		const auto draw = gxGpuPhysicalVramIntersection(clip, {a.x, a.y, a.x + width, a.y + height});
		if (draw.left >= draw.right || draw.top >= draw.bottom) return;
		if (state.material == GxGpuMaterial::Solid) {
			solidRectangle(draw, a.color);
			return;
		}
		const i32 sx = gxGpuDrawModeTextureRectangleXFlip(mode) ? -1 : 1;
		const i32 sy = gxGpuDrawModeTextureRectangleYFlip(mode) ? -1 : 1;
		const i32 u = (gxGpuTextureU(a.uv) + sx * (draw.left - a.x)) & 255;
		const i32 v = (gxGpuTextureV(a.uv) + sy * (draw.top - a.y)) & 255;
		width = draw.right - draw.left;
		height = draw.bottom - draw.top;
		const i32 lastU = u + sx * (width - 1), lastV = v + sy * (height - 1);

		// Split at the 8-bit texture page seams. Long unwrapped UV ramps
		// lose their half-texel phase in the Mali-400 interpolator. Admit the
		// entire sprite once: none of its tiles may sample its own writes.
		const u32 columns = 1u + (((sx > 0 ? u : 255 - u) + width - 1) >> 8);
		const u32 rows = 1u + (((sy > 0 ? v : 255 - v) + height - 1) >> 8);
		const u32 quads = columns * rows;
		primitiveLimit -= quads - 1u;
		auto* indices = admit(draw, quads * 6u, textureRead(std::min(u, lastU), std::min(v, lastV),
			std::max(u, lastU), std::max(v, lastV)));

		constexpr i16 half = GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE / 2;
		for (i16 top = draw.top, v0 = v; top < draw.bottom;) {
			const i16 bottom = std::min(draw.bottom, top + (sy > 0 ? 256 - v0 : v0 + 1));
			const i16 v1 = v0 + sy * (bottom - top);
			for (i16 left = draw.left, u0 = u; left < draw.right;) {
				const i16 right = std::min(draw.right, left + (sx > 0 ? 256 - u0 : u0 + 1));
				const i16 u1 = u0 + sx * (right - left);
				auto* out = appendQuad<GxGpuTexturedVertex>(indices);
				out[0] = {left, top, a.color, u0, v0, half, half, source};
				out[1] = {right, top, a.color, u1, v0, half, half, source};
				out[2] = {left, bottom, a.color, u0, v1, half, half, source};
				out[3] = {right, bottom, a.color, u1, v1, half, half, source};
				indices += 6;
				left = right;
				u0 = u1 & 255;
			}
			top = bottom;
			v0 = v1 & 255;
		}
	}

	void line(DrawVertex a, DrawVertex b) {
		if (gxGpuSegmentExceedsPrimitiveSize(a.x, a.y, b.x, b.y)) return;
		const i32 dx = gxGpuTriangleRasterShift(a.x, b.x, b.x);
		const i32 dy = gxGpuTriangleRasterShift(a.y, b.y, b.y);
		a.x += dx; b.x += dx;
		a.y += dy; b.y += dy;
		const auto draw = gxGpuPhysicalVramIntersection(clip, {std::min(a.x, b.x), std::min(a.y, b.y),
			std::max(a.x, b.x) + 1, std::max(a.y, b.y) + 1});
		if (draw.left >= draw.right || draw.top >= draw.bottom) return;
		if (a.x == b.x && a.y == b.y) {
			solidRectangle(draw, a.color);
			return;
		}

		// Expand a line into a one-pixel strip on its minor axis. Extend the
		// centerline to cover both inclusive endpoints. Interpolate RGB along
		// the strip, never a step index or a Q12 base in the fragment stage.
		const bool vertical = std::abs(b.y - a.y) > std::abs(b.x - a.x);
		if (vertical) { std::swap(a.x, a.y); std::swap(b.x, b.y); }
		if (a.x > b.x) std::swap(a, b);
		const bool gradient = ((a.color ^ b.color) & 0x00ffffffu) != 0u;
		const f32 pad = gradient ? 0.0f : 0.5f;
		const f32 offset = gradient ? 0.0f : static_cast<f32>(b.y - a.y) * 0.5f / (b.x - a.x);
		const f32 x0 = a.x + 0.5f - pad, x1 = b.x + 0.5f + pad;
		const f32 y0 = a.y - offset, y1 = b.y + offset;
		const auto vertex = [vertical](f32 along, f32 across, u32 color) {
			return vertical ? GxGpuSolidVertex{across, along, color} : GxGpuSolidVertex{along, across, color};
		};
		auto* indices = admit(draw, gradient ? 12u : 6u);
		auto* out = appendQuad<GxGpuSolidVertex>(indices);
		out[0] = vertex(x0, y0, a.color);
		out[1] = vertex(x1, y1, b.color);
		out[2] = vertex(x0, y0 + 1, a.color);
		out[3] = vertex(x1, y1 + 1, b.color);
		if (gradient) {
			// Interpolate between pixel centers, not the outer edges of the
			// strip. Two constant-color caps share those edges exactly, so
			// even a one-step gradient shades each endpoint exactly once.
			const u32 base = indices[0];
			indices[6] = base;     indices[7] = base + 2; indices[8] = base + 4;
			indices[9] = base + 3; indices[10] = base + 1; indices[11] = base + 5;
			out[4] = vertex(x0 - 0.5f, y0 + 0.5f, a.color);
			out[5] = vertex(x1 + 0.5f, y1 + 0.5f, b.color);
			geometry.vertexBytes += 2u * sizeof(GxGpuSolidVertex);
		}
	}

	bool triangle(DrawVertex a, DrawVertex b, DrawVertex c, bool secondHalf) {
		if (gxGpuTriangleExceedsPrimitiveSize(a.x, a.y, b.x, b.y, c.x, c.y)) return false;
		const i32 dx = gxGpuTriangleRasterShift(a.x, b.x, c.x);
		const i32 dy = gxGpuTriangleRasterShift(a.y, b.y, c.y);
		a.x += dx; b.x += dx; c.x += dx;
		a.y += dy; b.y += dy; c.y += dy;
		const auto draw = gxGpuPhysicalVramIntersection(clip, {std::min({a.x, b.x, c.x}), std::min({a.y, b.y, c.y}),
			std::max({a.x, b.x, c.x}), std::max({a.y, b.y, c.y})});
		if (draw.left >= draw.right || draw.top >= draw.bottom) return false;
		const i32 determinant = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
		if (!determinant) return false;
		if (state.material == GxGpuMaterial::Solid) {
			appendTriangle<GxGpuSolidVertex>(admit(draw, 3u),
				{a.x + 0.5f, a.y + 0.5f, a.color},
				{b.x + 0.5f, b.y + 0.5f, b.color},
				{c.x + 0.5f, c.y + 0.5f, c.color}, secondHalf);
			return true;
		}

		u32 plane[] = {gxGpuTextureU(a.uv), gxGpuTextureV(a.uv), gxGpuTextureU(b.uv), gxGpuTextureV(b.uv),
			gxGpuTextureU(c.uv), gxGpuTextureV(c.uv)};
		auto* indices = admit(draw, 3u, textureRead(std::min({plane[0], plane[2], plane[4]}), std::min({plane[1], plane[3], plane[5]}),
			std::max({plane[0], plane[2], plane[4]}), std::max({plane[1], plane[3], plane[5]})));
		// Apply the GX derivative truncation at the three vertices. The
		// Q12 correction includes the centre bias and less than
		// (1024+512)/4096 texel of derivative error.
		gxGpuTriangleAttributePlane(plane, 0, 2, determinant, a.x, a.y, b.x, b.y, c.x, c.y);
		const auto textured = [&](DrawVertex vertex) {
			const u32 u = gxGpuTextureU(vertex.uv), v = gxGpuTextureV(vertex.uv);
			const u32 du = plane[0] + plane[2] * vertex.x + plane[4] * vertex.y - (u << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS);
			const u32 dv = plane[1] + plane[3] * vertex.x + plane[5] * vertex.y - (v << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS);
			return GxGpuTexturedVertex{
				static_cast<i16>(vertex.x), static_cast<i16>(vertex.y), vertex.color,
				static_cast<i16>(u), static_cast<i16>(v), static_cast<i16>(du), static_cast<i16>(dv), source};
		};
		appendTriangle(indices, textured(a), textured(b), textured(c), secondHalf);
		return true;
	}
};

} // namespace

void GxGpuGeometry::build(const GxGpuCommandStorage& commands, size_t limit, u32 rowMask, bool coherentFetch) {
	vertexBytes = indexCount = primitiveCount = batchCount = 0u;
	Emitter emitter{*this, rowMask, coherentFetch};
	// A 1023x511 sprite can touch five by three pages, but takes only one
	// batch. A wrapped fill can take four. Polylines reserve per segment.
	constexpr u32 maxSpriteQuads = (1 + GX_GPU_MAX_PRIMITIVE_WIDTH / 256) * (1 + GX_GPU_MAX_PRIMITIVE_HEIGHT / 256);
	for (; commandIndex < limit && primitiveCount + maxSpriteQuads <= emitter.primitiveLimit && batchCount <= kCapacity - 4u; ++commandIndex) {
		const u8 kind = commands.commandKind[commandIndex];
		if (kind == GX_GPU_COMMAND_READ_VRAM_TO_CPU) continue;
		if (kind == GX_GPU_COMMAND_COPY_VRAM_TO_VRAM || kind == GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) {
			auto& batch = batches[batchCount++];
			batch.state.material = GxGpuMaterial::Transfer;
			batch.transferIndex = commandIndex;
			emitter.writes.clear();
			emitter.destination.clear(primitiveCount);
			continue;
		}
		const auto* words = commands.words.data() + commands.commandWordStart[commandIndex];
		emitter.state = classifyDraw(commands, commandIndex);
		if (kind == GX_GPU_COMMAND_FILL_RECTANGLE) {
			emitter.fill(words);
			continue;
		}
		const auto& state = emitter.state;
		emitter.clip = {static_cast<i32>(gxGpuDrawingAreaLeft(state.topLeft, state.bottomRight)),
			static_cast<i32>(gxGpuDrawingAreaTop(state.topLeft, state.bottomRight, state.yAddressWord)),
			static_cast<i32>(gxGpuDrawingAreaRightExclusive(state.topLeft, state.bottomRight)),
			static_cast<i32>(gxGpuDrawingAreaBottomExclusive(state.topLeft, state.bottomRight, state.yAddressWord))};
		const u32 mode = commands.commandDrawModeWord[commandIndex];
		const bool texture = state.material != GxGpuMaterial::Solid;
		if (texture) {
			emitter.source = {static_cast<u16>(gxGpuDrawModeTexturePageBaseX(mode)),
				static_cast<u16>(gxGpuDrawModeTexturePageBaseY(mode, state.yAddressWord)),
				static_cast<u16>(gxGpuTextureClutBaseX(words[2])),
				static_cast<u16>(gxGpuTextureClutBaseY(words[2], state.yAddressWord))};
		}
		const u32 record = commands.commandDrawIndex[commandIndex];
		const u32 offset = commands.commandDrawingOffsetWord[commandIndex];
		const i32 dx = gxGpuSigned11(offset), dy = gxGpuDrawingOffsetY(offset);
		const auto vertex = [&](u32 n) {
			const u32 position = n * commands.drawPositionStride[record];
			const u32 xy = words[1u + position];
			return DrawVertex{dx + gxGpuSigned11(xy), dy + gxGpuVertexY(xy),
				words[n * commands.drawColorStride[record]], texture ? words[2u + position] : 0u};
		};
		switch (kind) {
		case GX_GPU_COMMAND_DRAW_POLYGON: {
			const DrawVertex b = vertex(1), c = vertex(2);
			const bool first = emitter.triangle(vertex(0), b, c, false);
			if (commands.drawVertexCount[record] == 4u) emitter.triangle(c, b, vertex(3), first);
			break;
		}
		case GX_GPU_COMMAND_DRAW_RECTANGLE: {
			const u32 size = words[commands.drawSizeOffset[record]], opcode = commands.commandOpcode[commandIndex];
			emitter.rectangle(vertex(0), gxGpuCommandRectangleWidth(opcode, size), gxGpuCommandRectangleHeight(opcode, size), mode);
			break;
		}
		case GX_GPU_COMMAND_DRAW_LINE:
		case GX_GPU_COMMAND_DRAW_POLYLINE: {
			DrawVertex a = vertex(segment - 1u);
			for (; segment < commands.drawVertexCount[record]; ++segment) {
				if (primitiveCount == emitter.primitiveLimit || batchCount == kCapacity) return;
				const DrawVertex b = vertex(segment);
				emitter.line(a, b);
				a = b;
			}
			segment = 1u;
			break;
		}
		}
	}
}

} // namespace bmsx
