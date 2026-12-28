#include "render/backend/gles2/gx_gpu_geometry.h"

#include "render/backend/gx_gpu_render_rules.h"

#include <cstdlib>
#include <cstring>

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
		state.material = GxGpuMaterial::Line;
		state.dither = gxGpuDrawModeDitherEnabled(mode);
		return state;
	}
	const bool polygon = kind == GX_GPU_COMMAND_DRAW_POLYGON;
	state.dither = polygon && gxGpuDitheredPolygon(mode, opcode);
	const bool gouraud = polygon && gxGpuCommandGouraud(opcode);
	if (!textured) {
		state.planes = gouraud ? GX_PLANE_RGB : 0u;
		return state;
	}

	state.textureWindow = commands.commandTextureWindowWord[index];
	state.textureMode = std::min(gxGpuDrawModeTextureMode(mode), 2u);
	state.material = GxGpuMaterial::Textured;
	// 128 is unit gain: the dither offset cannot cross a 5-bit boundary.
	state.rawTexture = gxGpuCommandRawTextureEnabled(opcode) || (!gouraud
		&& (commands.words[commands.commandWordStart[index]] & 0x00ffffffu) == 0x00808080u);
	if (state.rawTexture) state.dither = false;
	if (polygon) state.planes = gouraud && !state.rawTexture ? GX_PLANE_BOTH : GX_PLANE_UV;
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

// A unit or constant ramp fits one signed mediump step. If its residual
// stays strictly within 1.5 texels either side of the anchor, rounding
// changes that ramp by at most one texel. The vertex stage places both
// possible transition edges once, rather than multiplying Q12 per pixel.
bool spriteRamp(u32 step, i32 extent) {
	constexpr i32 scale = GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
	const i32 slope = gxGpuTriangleAttributeSignedStep(step);
	const i32 whole = (slope + scale / 2) >> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
	return std::abs(whole) <= 1 && std::abs(slope - whole * scale) * extent < 3 * scale / 2;
}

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

	u16* admit(const GxGpuVramCopyRect& draw, u32 count, u8 stride, const GxGpuTextureRead& read = {}, u32 fillWord = 0u) {
		const bool textured = state.material == GxGpuMaterial::Textured;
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
			// Indices address the packed stream without padding between strides.
			const u8 offset = geometry.vertexBytes % stride;
			*batch = {state, draw, static_cast<u16>(geometry.primitiveCount), 0u, geometry.indexCount, 0u,
				fillWord, {static_cast<u16>(fillWord ? count : 0u)}, offset, stride, barrier};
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
	void appendTriangle(const GxGpuVramCopyRect& draw, Vertex a, Vertex b, Vertex c, bool secondHalf,
		const GxGpuTextureRead& read = {}) {
		auto* indices = admit(draw, 3u, sizeof(Vertex), read);
		const u32 base = geometry.vertexBytes / sizeof(Vertex);
		auto* out = reinterpret_cast<Vertex*>(geometry.vertices.data() + geometry.vertexBytes);
		// A quad's diagonal can be reused only when both the raster
		// shift and the anchor/planes agree across the two triangles.
		const bool shared = secondHalf && !std::memcmp(&out[-1], &a, sizeof(Vertex));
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

	GxGpuTextureRead textureRead(i32 u0, i32 v0, i32 u1, i32 v1) const {
		constexpr u32 shift = GxGpuVramCells::kShift;
		const u32 window = state.textureWindow;
		const u32 columns = gxGpuTextureAxisCells(u0, u1, shift + gxGpuTextureWordShift(state.textureMode),
			gxGpuTextureWindowAndX(window), gxGpuTextureWindowOrX(window));
		const u32 rows = gxGpuTextureAxisCells(v0, v1, shift, gxGpuTextureWindowAndY(window), gxGpuTextureWindowOrY(window));
		const u32 clutWidth = state.textureMode == GX_GPU_TEXTURE_MODE_PALETTE4 ? GX_GPU_CLUT_4BIT_WORDS
			: state.textureMode == GX_GPU_TEXTURE_MODE_PALETTE8 ? GX_GPU_CLUT_8BIT_WORDS : 0u;
		return {std::rotl(static_cast<u64>(columns), source.pageX >> shift), static_cast<u16>(rows),
			static_cast<u8>((source.pageY & rowMask) >> shift), static_cast<u8>((source.clutY & rowMask) >> shift),
			static_cast<u8>(source.clutX >> shift), static_cast<u8>(clutWidth >> shift)};
	}

	void solidRectangle(const GxGpuVramCopyRect& draw, u32 color, bool fill = false) {
		const f32 left = draw.left, top = draw.top, right = draw.right, bottom = draw.bottom;
		auto* out = appendQuad<GxGpuSolidVertex>(admit(draw, 6u, sizeof(GxGpuSolidVertex), {}, fill ? color : 0u));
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
		auto* indices = admit(draw, quads * 6u, sizeof(GxGpuTexturedVertex), textureRead(std::min(u, lastU), std::min(v, lastV),
			std::max(u, lastU), std::max(v, lastV)));

		for (i16 top = draw.top, v0 = v; top < draw.bottom;) {
			const i16 bottom = std::min(draw.bottom, top + (sy > 0 ? 256 - v0 : v0 + 1));
			const i16 v1 = v0 + sy * (bottom - top);
			for (i16 left = draw.left, u0 = u; left < draw.right;) {
				const i16 right = std::min(draw.right, left + (sx > 0 ? 256 - u0 : u0 + 1));
				const i16 u1 = u0 + sx * (right - left);
				auto* out = appendQuad<GxGpuTexturedVertex>(indices);
				out[0] = {left, top, a.color, static_cast<f32>(u0), static_cast<f32>(v0), source};
				out[1] = {right, top, a.color, static_cast<f32>(u1), static_cast<f32>(v0), source};
				out[2] = {left, bottom, a.color, static_cast<f32>(u0), static_cast<f32>(v1), source};
				out[3] = {right, bottom, a.color, static_cast<f32>(u1), static_cast<f32>(v1), source};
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
		// Native line coverage and colour planes, as in Beetle PSX RHI.
		// Order non-points from the left (vertical: second endpoint).
		const i32 steps = std::max(std::abs(b.x - a.x), std::abs(b.y - a.y));
		if (a.x >= b.x && steps != 0) std::swap(a, b);
		i32 dr = 0, dg = 0, db = 0;
		if (steps != 0 && ((a.color ^ b.color) & 0x00ffffffu)) {
			dr = gxGpuLineColorStep(a.color & 255u, b.color & 255u, steps);
			dg = gxGpuLineColorStep((a.color >> 8u) & 255u, (b.color >> 8u) & 255u, steps);
			db = gxGpuLineColorStep((a.color >> 16u) & 255u, (b.color >> 16u) & 255u, steps);
		}
		auto* out = appendQuad<GxGpuLineVertex>(admit(draw, 6u, sizeof(GxGpuLineVertex)));
		for (u32 corner = 0; corner < 4u; ++corner) {
			out[corner] = {
				static_cast<i16>(a.x), static_cast<i16>(a.y), (a.color & 0x00ffffffu) | (corner << 24u),
				static_cast<i16>(b.y - a.y), static_cast<i16>(dr >> 10), static_cast<i16>(dg >> 10), static_cast<i16>(db >> 10),
				static_cast<u16>(b.x - a.x), static_cast<u16>(dr & 1023), static_cast<u16>(dg & 1023), static_cast<u16>(db & 1023),
			};
		}
	}

	bool triangle(DrawVertex a, DrawVertex b, DrawVertex c, bool secondHalf) {
		if (gxGpuTriangleExceedsPrimitiveSize(a.x, a.y, b.x, b.y, c.x, c.y)) return false;
		const i32 dx = gxGpuTriangleRasterShift(a.x, b.x, c.x);
		const i32 dy = gxGpuTriangleRasterShift(a.y, b.y, c.y);
		a.x += dx; b.x += dx; c.x += dx;
		a.y += dy; b.y += dy; c.y += dy;
		const GxGpuVramCopyRect bounds{std::min({a.x, b.x, c.x}), std::min({a.y, b.y, c.y}),
			std::max({a.x, b.x, c.x}), std::max({a.y, b.y, c.y})};
		const auto draw = gxGpuPhysicalVramIntersection(clip, bounds);
		if (draw.left >= draw.right || draw.top >= draw.bottom) return false;
		const i32 determinant = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
		if (!determinant) return false;
		if (!state.planes) {
			appendTriangle<GxGpuSolidVertex>(draw,
				{a.x + 0.5f, a.y + 0.5f, a.color},
				{b.x + 0.5f, b.y + 0.5f, b.color},
				{c.x + 0.5f, c.y + 0.5f, c.color}, secondHalf);
			return true;
		}

		// Beetle PSX RHI evaluates both attributes in native pixel space.
		// Carry the shared anchor rather than three independent origins:
		// the shader starts each channel at its byte value plus half a step.
		u32 uv[6], rgb[9];
		GxGpuTextureRead read{};
		if (state.material == GxGpuMaterial::Textured) {
			uv[0] = gxGpuTextureU(a.uv); uv[1] = gxGpuTextureV(a.uv);
			uv[2] = gxGpuTextureU(b.uv); uv[3] = gxGpuTextureV(b.uv);
			uv[4] = gxGpuTextureU(c.uv); uv[5] = gxGpuTextureV(c.uv);
			read = textureRead(std::min({uv[0], uv[2], uv[4]}), std::min({uv[1], uv[3], uv[5]}),
				std::max({uv[0], uv[2], uv[4]}), std::max({uv[1], uv[3], uv[5]}));
			gxGpuTriangleAttributePlane(uv, 0, 2, determinant, a.x, a.y, b.x, b.y, c.x, c.y);
			// DuckStation's sprite polygons have zero cross derivatives.
			// Test each triangle's native steps, not the quad's first half.
			if (state.planes != GX_PLANE_BOTH) {
				const auto planes = !(uv[3] | uv[4]) && spriteRamp(uv[2], bounds.right - bounds.left)
					&& spriteRamp(uv[5], bounds.bottom - bounds.top) ? GX_PLANE_SPRITE : GX_PLANE_UV;
				secondHalf = secondHalf && planes == state.planes;
				state.planes = planes;
			}
		}
		if (state.planes & GX_PLANE_RGB) {
			rgb[0] = a.color & 255u; rgb[1] = (a.color >> 8u) & 255u; rgb[2] = (a.color >> 16u) & 255u;
			rgb[3] = b.color & 255u; rgb[4] = (b.color >> 8u) & 255u; rgb[5] = (b.color >> 16u) & 255u;
			rgb[6] = c.color & 255u; rgb[7] = (c.color >> 8u) & 255u; rgb[8] = (c.color >> 16u) & 255u;
			gxGpuTriangleAttributePlane(rgb, 0, 3, determinant, a.x, a.y, b.x, b.y, c.x, c.y);
		}
		const auto anchor = gxGpuTrianglePlaneAnchor(a.x, b.x, c.x);
		const auto& base = anchor == 0 ? a : anchor == 1 ? b : c;
		GxGpuPlaneOrigin origin{};
		origin.anchorX = base.x;
		origin.anchorY = base.y;
		origin.color = base.color;
		if (state.material == GxGpuMaterial::Textured) {
			// The page begins on a 64 by 256 grid, leaving the low
			// eight bits for the anchor texel.
			origin.pageU = (source.pageX << 2) | gxGpuTextureU(base.uv);
			origin.pageV = source.pageY | gxGpuTextureV(base.uv);
			origin.clutX = source.clutX;
			origin.clutY = source.clutY;
		}
		const auto vertex = [&](DrawVertex point) {
			auto out = origin;
			out.x = point.x;
			out.y = point.y;
			return out;
		};
		if (state.planes == GX_PLANE_SPRITE) {
			const auto sprite = [&](DrawVertex point) {
				return GxGpuSpritePolygonVertex{vertex(point), static_cast<i16>(uv[2]), static_cast<i16>(uv[5])};
			};
			appendTriangle(draw, sprite(a), sprite(b), sprite(c), secondHalf, read);
			return true;
		}
		const auto step = [](u16* out, u32 x, u32 y, u32 z) {
			out[0] = x; out[1] = y; out[2] = z;
			out[3] = (x >> 16) | ((y >> 16) << 4) | ((z >> 16) << 8);
		};
		GxGpuPolygonVertex v{};
		if (state.planes & GX_PLANE_RGB) {
			step(v.dx, rgb[3], rgb[4], rgb[5]);
			step(v.dy, rgb[6], rgb[7], rgb[8]);
		} else {
			step(v.dx, uv[2], uv[3], 0);
			step(v.dy, uv[4], uv[5], 0);
		}
		const auto polygon = [&](DrawVertex point) {
			auto out = v;
			out.origin = vertex(point);
			return out;
		};
		if (state.planes == GX_PLANE_BOTH) {
			const auto shaded = [&](DrawVertex point) {
				return GxGpuShadedTextureVertex{polygon(point),
					static_cast<u16>(uv[2]), static_cast<u16>(uv[3]), static_cast<u16>(uv[4]), static_cast<u16>(uv[5]),
					static_cast<u16>((uv[2] >> 16) | ((uv[3] >> 16) << 4)),
					static_cast<u16>((uv[4] >> 16) | ((uv[5] >> 16) << 4))};
			};
			appendTriangle(draw, shaded(a), shaded(b), shaded(c), secondHalf, read);
		} else {
			appendTriangle(draw, polygon(a), polygon(b), polygon(c), secondHalf, read);
		}
		return true;
	}
};

} // namespace

// Project the actual destinations of this draw run, not the entire scissor.
// The two E3/E4 areas can alternate. Only a miss requests a projection;
// even on repeated evictions each batch contributes to the masks once.
GxGpuVramCopyRect GxGpuGeometry::projectDrawRegion(u32 index, const GxGpuVramCopyRect& draw, i32 rows) {
	const auto& state = batches[index].state;
	if (index >= projectedEnd) {
		primaryArea = {index, 0, 0};
		secondaryArea = {};
		for (projectedEnd = index; projectedEnd < batchCount; ++projectedEnd) {
			const auto& batch = batches[projectedEnd];
			if (batch.state.material == GxGpuMaterial::Transfer || batch.clearWord) break;
			auto* area = &primaryArea;
			if (!batch.state.sameDrawingArea(state)) {
				area = &secondaryArea;
				if (!area->columns) area->first = projectedEnd;
				else if (!batch.state.sameDrawingArea(batches[area->first].state)) break;
			}
			GxGpuVramCopyRect b;
			gxGpuPhysicalDrawBounds(b, batch.bounds, rows);
			area->columns |= (1u << ((b.right + 63) >> 6)) - (1u << (b.left >> 6));
			area->rows |= (1u << ((b.bottom + 63) >> 6)) - (1u << (b.top >> 6));
		}
	}
	const auto& area = state.sameDrawingArea(batches[primaryArea.first].state) ? primaryArea : secondaryArea;
	// Each bit covers one 64-word allocation unit. Stop at the first
	// untouched column or row on either side, leaving sparse islands apart.
	const auto start = [](u32 mask, i32 coord) {
		return static_cast<i32>(std::bit_width(~mask & ((1u << (coord >> 6)) - 1u))) << 6;
	};
	const auto end = [](u32 mask, i32 coord) {
		return std::countr_zero(~mask & (~0u << (coord >> 6))) << 6;
	};
	GxGpuVramCopyRect clip;
	gxGpuPhysicalDrawBounds(clip, state.drawingArea(), rows);
	// Dirty columns are published whole; adjacent Y owners can share a cell.
	constexpr i32 cellMask = (1 << GxGpuVramCells::kShift) - 1;
	clip.left &= ~cellMask;
	clip.right = (clip.right + cellMask) & ~cellMask;
	return gxGpuPhysicalVramIntersection(clip, {start(area.columns, draw.left), start(area.rows, draw.top),
		end(area.columns, draw.left), end(area.rows, draw.top)});
}

void GxGpuGeometry::build(const GxGpuCommandStorage& commands, size_t limit, u32 rowMask, bool coherentFetch) {
	vertexBytes = indexCount = primitiveCount = batchCount = projectedEnd = 0u;
	Emitter emitter{*this, rowMask, coherentFetch};
	// A 1023x511 sprite can touch five by three pages, but takes only one
	// batch. A wrapped fill can take four.
	constexpr u32 maxSpriteQuads = (1 + GX_GPU_MAX_PRIMITIVE_WIDTH / 256) * (1 + GX_GPU_MAX_PRIMITIVE_HEIGHT / 256);
	for (; commandIndex < limit && primitiveCount + maxSpriteQuads <= emitter.primitiveLimit && batchCount <= kCapacity - 4u
		&& vertexBytes + maxSpriteQuads * 4u * sizeof(GxGpuTexturedVertex) <= kVertexBytes; ++commandIndex) {
		const u8 kind = commands.commandKind[commandIndex];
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
		emitter.clip = state.drawingArea();
		const u32 mode = commands.commandDrawModeWord[commandIndex];
		const bool texture = state.material == GxGpuMaterial::Textured;
		if (texture) {
			emitter.source = {static_cast<u16>(gxGpuDrawModeTexturePageBaseX(mode)),
				static_cast<u16>(gxGpuDrawModeTexturePageBaseY(mode, state.yAddressWord)),
				static_cast<u16>(gxGpuTextureClutBaseX(words[2])),
				static_cast<u16>(gxGpuTextureClutBaseY(words[2], state.yAddressWord))};
		}
		const auto& command = GX_GPU_GP0_COMMANDS[commands.commandOpcode[commandIndex]];
		const u32 offset = commands.commandDrawingOffsetWord[commandIndex];
		const i32 dx = gxGpuSigned11(offset), dy = gxGpuDrawingOffsetY(offset);
		const auto vertex = [&](u32 n) {
			const u32 position = n * command.positionStride;
			const u32 xy = words[1u + position];
			return DrawVertex{dx + gxGpuSigned11(xy), dy + gxGpuVertexY(xy),
				words[n * command.colorStride], texture ? words[2u + position] : 0u};
		};
		switch (kind) {
		case GX_GPU_COMMAND_DRAW_POLYGON: {
			const DrawVertex b = vertex(1), c = vertex(2);
			const bool first = emitter.triangle(vertex(0), b, c, false);
			if (command.vertexCount == 4u) emitter.triangle(c, b, vertex(3), first);
			break;
		}
		case GX_GPU_COMMAND_DRAW_RECTANGLE: {
			const u32 size = commands.commandRectangleSize[commandIndex];
			emitter.rectangle(vertex(0), size & 0xffffu, size >> 16u, mode);
			break;
		}
		case GX_GPU_COMMAND_DRAW_LINE:
		case GX_GPU_COMMAND_DRAW_POLYLINE:
			emitter.line(vertex(0), vertex(1));
			break;
		}
	}
}

} // namespace bmsx
