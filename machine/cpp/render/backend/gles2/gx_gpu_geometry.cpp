#include "render/backend/gles2/gx_gpu_geometry.h"

#include "render/backend/gx_gpu_render_rules.h"

namespace bmsx {
namespace {

GxGpuBatchState classifyDraw(const GxGpuCommandStorage& commands, u32 index, bool hardwareBlending) {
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
	const bool checkMask = gxGpuMaskBitCheckBeforeDraw(state.maskBitMode);
	state.blend = gxGpuCommandSemiTransparencyEnabled(opcode);
	state.blendMode = state.blend ? gxGpuDrawModeTransparencyMode(mode) : 0u;
	state.hardwareBlend = state.blend && hardwareBlending && !checkMask;
	if (kind == GX_GPU_COMMAND_DRAW_LINE || kind == GX_GPU_COMMAND_DRAW_POLYLINE) {
		state.dither = gxGpuDrawModeDitherEnabled(mode);
		return state;
	}
	const bool polygon = kind == GX_GPU_COMMAND_DRAW_POLYGON;
	state.dither = polygon && gxGpuDitheredPolygon(mode, opcode);
	if (!gxGpuCommandTextureEnabled(opcode)) return state;

	state.polygon = polygon;
	state.textureWindow = commands.commandTextureWindowWord[index];
	state.textureMode = std::min(gxGpuDrawModeTextureMode(mode), 2u);
	state.material = GxGpuMaterial::Textured;
	state.rawTexture = gxGpuCommandRawTextureEnabled(opcode);
	if (!state.blend && !checkMask && state.textureWindow == 0u &&
		(state.rawTexture || !polygon || !gxGpuCommandGouraud(opcode))) {
		const u32 gain = commands.words[commands.commandWordStart[index]] & 0x00ffffffu;
		if (state.rawTexture || gain == 0x00808080u || gain == 0u) {
			state.material = !state.rawTexture && gain == 0u ? GxGpuMaterial::ZeroGain : GxGpuMaterial::OpaqueWord;
			state.rawTexture = false;
			state.dither = false;
		}
	}
	return state;
}

struct DrawVertex {
	i32 x, y;
	u32 color;
	u32 uv;
};

struct Emitter {
	GxGpuGeometry& geometry;
	const u32 rowMask;
	GxGpuVramCopyRect writes{};
	GxGpuBatchState state{};
	GxGpuVramCopyRect clip{};
	GxGpuTextureSource source{};

	void admit(const GxGpuVramCopyRect& draw, u32 count, const GxGpuTextureRead& read = {}) {
		const bool textured = state.material != GxGpuMaterial::Solid;
		const auto overlaps = [&](u32 x, u32 y, u32 width, u32 height) {
			return gxGpuVramLogicalAreaOverlapsBounds(x, y, width, height, writes.left, writes.top,
				writes.right, writes.bottom, state.yAddressWord, rowMask);
		};
		// Two-pass textured blending cannot move an opaque texel past a
		// translucent texel at the same address. Single-pass RGB5 blending can.
		const bool ordered = gxGpuMaskBitCheckBeforeDraw(state.maskBitMode) ||
			(state.blend && (!state.hardwareBlend || textured));
		bool barrier = ordered && overlaps(draw.left, draw.top, draw.right - draw.left, draw.bottom - draw.top);
		if (textured) {
			barrier |= overlaps(read.x, read.y, read.width, read.height) ||
				(read.clutWidth && overlaps(read.clutX, read.clutY, read.clutWidth, 1u));
			geometry.reads[geometry.primitiveCount] = read;
		}
		if (barrier) writes = {};
		includeGxGpuVramCopyRect(writes, draw);

		GxGpuPrimitiveBatch* batch = geometry.batchCount ? &geometry.batches[geometry.batchCount - 1u] : nullptr;
		// A draw iterates logical bands in ascending order. Never let a later
		// low-band write precede a high-band write to the same physical cell.
		if (!batch || barrier || batch->state.material == GxGpuMaterial::Transfer || state != batch->state ||
			batch->bounds.bottom - draw.top > static_cast<i32>(rowMask + 1u)) {
			batch = &geometry.batches[geometry.batchCount++];
			*batch = {state, draw, geometry.primitiveCount, 0u,
				textured ? geometry.texturedCount : geometry.solidCount, 0u, 0u, barrier};
		} else {
			includeGxGpuVramCopyRect(batch->bounds, draw);
		}
		geometry.bounds[geometry.primitiveCount++] = draw;
		++batch->primitiveCount;
		batch->vertexCount += count;
	}

	GxGpuTextureRead textureRead(i32 u0, i32 v0, i32 u1, i32 v1) const {
		if ((state.textureWindow & 31u) || u0 < 0 || u1 >= 256) { u0 = 0; u1 = 255; }
		if ((state.textureWindow & (31u << 5u)) || v0 < 0 || v1 >= 256) { v0 = 0; v1 = 255; }
		const u32 shift = gxGpuTextureWordShift(state.textureMode);
		const u32 clutWidth = state.textureMode == 0u ? GX_GPU_CLUT_4BIT_WORDS
			: state.textureMode == 1u ? GX_GPU_CLUT_8BIT_WORDS : 0u;
		return {static_cast<u16>(source.pageX + (u0 >> shift)), static_cast<u16>(source.pageY + v0),
			static_cast<u16>((u1 >> shift) - (u0 >> shift) + 1), static_cast<u16>(v1 - v0 + 1),
			source.clutX, source.clutY, static_cast<u16>(clutWidth)};
	}

	GxGpuSolidVertex* solidQuad(const GxGpuVramCopyRect& draw, GxGpuSolidVertex a, GxGpuSolidVertex b,
		GxGpuSolidVertex c, GxGpuSolidVertex d, u32 count = 6u) {
		admit(draw, count);
		auto* out = geometry.solid.data() + geometry.solidCount;
		out[0] = a; out[1] = b; out[2] = c;
		out[3] = c; out[4] = b; out[5] = d;
		geometry.solidCount += count;
		return out;
	}

	void solidRectangle(const GxGpuVramCopyRect& draw, u32 color) {
		const f32 left = draw.left, top = draw.top, right = draw.right, bottom = draw.bottom;
		solidQuad(draw, {left, top, color}, {right, top, color}, {left, bottom, color}, {right, bottom, color});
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
					static_cast<i32>(x + columns), static_cast<i32>(y + rows)}, words[0]);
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
		const i32 du = sx * (draw.right - draw.left);
		const i32 dv = sy * (draw.bottom - draw.top);
		admit(draw, 6u, textureRead(std::min(u, u + du - sx), std::min(v, v + dv - sy),
			std::max(u, u + du - sx), std::max(v, v + dv - sy)));

		// Keep half-texel centers representable through the largest sprite on
		// mediump GLES2. The texture unit consumes coordinates modulo 256.
		const i16 u0 = u + (sx < 0 ? 1 : -256), u1 = u0 + du;
		const i16 v0 = v + (sy < 0 ? 1 : -256), v1 = v0 + dv;
		const i16 left = draw.left, top = draw.top, right = draw.right, bottom = draw.bottom;
		auto* out = geometry.textured.data() + geometry.texturedCount;
		out[0] = {left, top, a.color, u0, v0, 0, 0, source};
		out[1] = {right, top, a.color, u1, v0, 0, 0, source};
		out[2] = {left, bottom, a.color, u0, v1, 0, 0, source};
		out[3] = out[2];
		out[4] = out[1];
		out[5] = {right, bottom, a.color, u1, v1, 0, 0, source};
		geometry.texturedCount += 6u;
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
		auto* out = solidQuad(draw, vertex(x0, y0, a.color), vertex(x1, y1, b.color),
			vertex(x0, y0 + 1, a.color), vertex(x1, y1 + 1, b.color), gradient ? 12u : 6u);
		if (gradient) {
			// Interpolate between pixel centers, not the outer edges of the
			// strip. Two constant-color caps share those edges exactly, so
			// even a one-step gradient shades each endpoint exactly once.
			out[6] = out[0]; out[7] = out[2]; out[8] = vertex(x0 - 0.5f, y0 + 0.5f, a.color);
			out[9] = out[5]; out[10] = out[1]; out[11] = vertex(x1 + 0.5f, y1 + 0.5f, b.color);
		}
	}

	void triangle(DrawVertex a, DrawVertex b, DrawVertex c) {
		if (gxGpuTriangleExceedsPrimitiveSize(a.x, a.y, b.x, b.y, c.x, c.y)) return;
		const i32 dx = gxGpuTriangleRasterShift(a.x, b.x, c.x);
		const i32 dy = gxGpuTriangleRasterShift(a.y, b.y, c.y);
		a.x += dx; b.x += dx; c.x += dx;
		a.y += dy; b.y += dy; c.y += dy;
		const auto draw = gxGpuPhysicalVramIntersection(clip, {std::min({a.x, b.x, c.x}), std::min({a.y, b.y, c.y}),
			std::max({a.x, b.x, c.x}), std::max({a.y, b.y, c.y})});
		if (draw.left >= draw.right || draw.top >= draw.bottom) return;
		const i32 determinant = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
		if (!determinant) return;
		if (state.material == GxGpuMaterial::Solid) {
			admit(draw, 3u);
			geometry.solid[geometry.solidCount++] = {a.x + 0.5f, a.y + 0.5f, a.color};
			geometry.solid[geometry.solidCount++] = {b.x + 0.5f, b.y + 0.5f, b.color};
			geometry.solid[geometry.solidCount++] = {c.x + 0.5f, c.y + 0.5f, c.color};
			return;
		}

		u32 plane[] = {gxGpuTextureU(a.uv), gxGpuTextureV(a.uv), gxGpuTextureU(b.uv), gxGpuTextureV(b.uv),
			gxGpuTextureU(c.uv), gxGpuTextureV(c.uv)};
		admit(draw, 3u, textureRead(std::min({plane[0], plane[2], plane[4]}), std::min({plane[1], plane[3], plane[5]}),
			std::max({plane[0], plane[2], plane[4]}), std::max({plane[1], plane[3], plane[5]})));
		// Apply the GX derivative truncation at the three vertices. The
		// correction from the integer UV is below (1024+512)/4096 texels,
		// so signed 16-bit residuals preserve all twelve fractional bits.
		gxGpuTriangleAttributePlane(plane, 0, 2, determinant, a.x, a.y, b.x, b.y, c.x, c.y);
		const auto emit = [&](DrawVertex vertex) {
			const u32 u = gxGpuTextureU(vertex.uv), v = gxGpuTextureV(vertex.uv);
			const u32 du = plane[0] + plane[2] * vertex.x + plane[4] * vertex.y - (u << 12u) - 2048u;
			const u32 dv = plane[1] + plane[3] * vertex.x + plane[5] * vertex.y - (v << 12u) - 2048u;
			geometry.textured[geometry.texturedCount++] = {
				static_cast<i16>(vertex.x), static_cast<i16>(vertex.y), vertex.color,
				static_cast<i16>(u), static_cast<i16>(v), static_cast<i16>(du), static_cast<i16>(dv), source};
		};
		emit(a); emit(b); emit(c);
	}
};

} // namespace

void GxGpuGeometry::build(const GxGpuCommandStorage& commands, size_t limit, u32 rowMask, bool hardwareBlending) {
	solidCount = texturedCount = primitiveCount = batchCount = 0u;
	Emitter emitter{*this, rowMask};
	// A fill can cross one X and one Y seam. Reserve four primitive slots
	// at command boundaries; polylines also check at segment boundaries.
	for (; commandIndex < limit && primitiveCount <= kCapacity - 4u && batchCount <= kCapacity - 4u
		&& solidCount <= solid.size() - 24u; ++commandIndex) {
		const u8 kind = commands.commandKind[commandIndex];
		if (kind == GX_GPU_COMMAND_READ_VRAM_TO_CPU) continue;
		if (kind == GX_GPU_COMMAND_COPY_VRAM_TO_VRAM || kind == GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) {
			auto& batch = batches[batchCount++];
			batch.state.material = GxGpuMaterial::Transfer;
			batch.transferIndex = commandIndex;
			emitter.writes = {};
			continue;
		}
		const auto* words = commands.words.data() + commands.commandWordStart[commandIndex];
		emitter.state = classifyDraw(commands, commandIndex, hardwareBlending);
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
			emitter.triangle(vertex(0), b, c);
			if (commands.drawVertexCount[record] == 4u) emitter.triangle(c, b, vertex(3));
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
				if (primitiveCount == kCapacity || batchCount == kCapacity || solidCount + 12u > solid.size()) return;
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
