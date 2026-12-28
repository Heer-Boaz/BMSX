#include "render/backend/software/gx_gpu_triangle.h"

#include "common/compiler.h"
#include "machine/devices/gx/gpu_command_storage.h"
#include "render/backend/software/gx_gpu_blocks.h"
#include "render/backend/software/gx_gpu_sprite.h"
#include "render/backend/software/gx_gpu_state.h"
#include "render/backend/software/gx_gpu_vram.h"

#include <algorithm>
#include <bit>
#include <cstddef>
#include <cstdlib>

namespace bmsx {
namespace {

struct Vertex {
	i32 x, y;
	u32 color;
	u32 texture;
};

// Normalized reciprocals as in gpu_neon. Bias the numerator by height-1
// before multiplication to include left edges and exclude right edges.
constexpr auto kEdgeReciprocal = [] {
	std::array<i64, GX_GPU_MAX_PRIMITIVE_HEIGHT> table{};
	for (u32 height = 1; height < table.size(); ++height) {
		const u32 shift = 51u - std::countl_zero(height);
		const i64 reciprocal = ((1ll << shift) + height - 1) / height;
		table[height] = reciprocal << (32u - shift);
	}
	return table;
}();

struct Edge {
	i64 x;
	i64 step;

	void start(const Vertex& a, const Vertex& b, i32 top, i32 stride) {
		const i32 height = b.y - a.y;
		const i64 reciprocal = kEdgeReciprocal[height];
		const i64 slope = (b.x - a.x) * reciprocal;
		x = (height * a.x + height - 1) * reciprocal + (top - a.y) * slope;
		step = stride * slope;
	}

	std::array<i32, 4> nextFour() {
		const i64 first = x;
		const i64 second = x + step;
		const i64 pair = step + step;
		x += pair + pair;
		return {
			static_cast<i32>(first >> 32), static_cast<i32>(second >> 32),
			static_cast<i32>((first + pair) >> 32), static_cast<i32>((second + pair) >> 32),
		};
	}
};

struct TrianglePlanes {
	std::array<u32, GX_GPU_TRIANGLE_UV_COMPONENTS * GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES> uv;
	std::array<u32, GX_GPU_TRIANGLE_COLOR_COMPONENTS * GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES> rgb;
};

struct TriangleEdges {
	Edge left, right, lower;
	i32 firstX, lastX, y, bottom, stride, middle;
};

static_assert(GX_GPU_MAX_PRIMITIVE_HEIGHT % 4 == 0);

#if defined(BMSX_PLATFORM_SNESMINI)
enum class LowerEdge : u32 { None, Left, Right };
static_assert(alignof(TriangleEdges) == 8 && sizeof(Edge) == 16);
static_assert(offsetof(TriangleEdges, firstX) == 48 && offsetof(TriangleEdges, middle) == 68);
static_assert(offsetof(TrianglePlanes, rgb) == 24);
static_assert(sizeof(GxGpuTriangleSpan) == 6);
static_assert(offsetof(GxGpuTriangleSpans, uvrg) == 3072 && offsetof(GxGpuTriangleSpans, blue) == 11264);
static_assert(offsetof(GxGpuTriangleSpans, dx) == 13312 && offsetof(GxGpuTriangleSpans, blueDx) == 13328);
static_assert(offsetof(GxGpuTriangleSpans, count) == 13336);
extern "C" u32 bmsx_gx_setup_spans(GxGpuTriangleSpans*, const TriangleEdges*, const TrianglePlanes*, LowerEdge);
#endif

// Like gpu_neon's setup_spans_set_x4, both short edges advance alongside
// the long edge. Select the lower one from the middle vertex's row onward.
// Only the exact row count is consumed, including zero-width clipped spans.
template<bool Interpolate>
void setupSpans(GxGpuTriangleSpans& spans, const TrianglePlanes& planes,
	const Vertex& a, const Vertex& b, const Vertex& c, i32 y, i32 bottom, i32 stride, i32 firstX, i32 lastX) {
	const bool majorLeft = (b.x - a.x) * (c.y - a.y) > (c.x - a.x) * (b.y - a.y);
	const bool split = y < b.y && b.y < bottom;
	TriangleEdges lines;
	Edge& major = majorLeft ? lines.left : lines.right;
	Edge& minor = majorLeft ? lines.right : lines.left;
	Edge& lower = lines.lower;
	major.start(a, c, y, stride);
	if (y < b.y) minor.start(a, b, y, stride);
	else minor.start(b, c, y, stride);
	if (split) lower.start(b, c, y, stride);
#if defined(BMSX_PLATFORM_SNESMINI)
	lines.firstX = firstX;
	lines.lastX = lastX;
	lines.y = y;
	lines.bottom = bottom;
	lines.stride = stride;
	lines.middle = b.y;
	const auto side = !split ? LowerEdge::None : (majorLeft ? LowerEdge::Right : LowerEdge::Left);
	if (!bmsx_gx_setup_spans(&spans, &lines, Interpolate ? &planes : nullptr, side)) spans.count = 0;
#else
	const auto& uv = planes.uv;
	const auto& rgb = planes.rgb;
	const u32 rows = spans.count;
	bool covered = false;
	for (u32 row = 0; row < rows; row += 4) {
		const auto longX = major.nextFour();
		auto shortX = minor.nextFour();
		if (split) {
			const auto alternate = lower.nextFour();
			for (i32 lane = 0; lane < 4; ++lane) {
				if (y + lane * stride >= b.y) shortX[lane] = alternate[lane];
			}
		}
		const auto& left = majorLeft ? longX : shortX;
		const auto& right = majorLeft ? shortX : longX;
		for (u32 lane = 0; lane < 4; ++lane, y += stride) {
			const u32 i = row + lane;
			const i32 x0 = std::clamp(left[lane], firstX, lastX);
			const i32 x1 = std::clamp(right[lane], firstX, lastX);
			covered |= (x0 != x1) & (y < bottom);
			spans.edges[i] = {static_cast<u16>(x0), static_cast<u16>(x1), static_cast<u16>(y)};
			if constexpr (Interpolate) {
				const u32 x = static_cast<u32>(x0) & ~7u;
				spans.uvrg[i] = {
					uv[0] + y * uv[4] + x * uv[2], uv[1] + y * uv[5] + x * uv[3],
					rgb[0] + y * rgb[6] + x * rgb[3], rgb[1] + y * rgb[7] + x * rgb[4],
				};
				spans.blue[i] = rgb[2] + y * rgb[8] + x * rgb[5];
			}
		}
	}
	if (!covered) spans.count = 0;
#endif
}

void drawTriangle(GxGpuSoftwareState& software, const GxGpuCommandStorage& commands, size_t index,
	u32 state, Vertex a, Vertex b, Vertex c, i32 clipTop, i32 clipBottom) {
	if (gxGpuTriangleExceedsPrimitiveSize(a.x, a.y, b.x, b.y, c.x, c.y)) return;
	const i32 determinant = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
	if (!determinant) return;
	const i32 shiftX = gxGpuTriangleRasterShift(a.x, b.x, c.x);
	const i32 shiftY = gxGpuTriangleRasterShift(a.y, b.y, c.y);
	a.x += shiftX; b.x += shiftX; c.x += shiftX;
	a.y += shiftY; b.y += shiftY; c.y += shiftY;

	const u32 ext = commands.commandVramYAddressExtensionWord[index];
	const u32 tl = commands.commandDrawingAreaTopLeftWord[index];
	const u32 br = commands.commandDrawingAreaBottomRightWord[index];
	const i32 left = std::max<i32>(gxGpuDrawingAreaLeft(tl, br), std::min({a.x, b.x, c.x}));
	const i32 right = std::min<i32>(gxGpuDrawingAreaRightExclusive(tl, br), std::max({a.x, b.x, c.x}));
	const i32 top = std::max<i32>(clipTop, std::min({a.y, b.y, c.y}));
	const i32 bottom = std::min<i32>(clipBottom, std::max({a.y, b.y, c.y}));
	const i32 skipped = commands.commandSkippedLineParity[index];
	const i32 lineShift = skipped != GX_GPU_SKIPPED_LINE_NONE;
	const i32 y = top + ((top & 1) == skipped);
	if (left >= right || y >= bottom) return;
	auto& spans = software.triangle;
	spans.count = (bottom - y + lineShift) >> lineShift;
	const bool interpolate = (state & (GX_BLOCK_TEXTURE | GX_BLOCK_SHADE)) != 0;

	// GX anchors its Q12 planes in command order, before Y sorting.
	TrianglePlanes planes;
	auto& uv = planes.uv;
	auto& rgb = planes.rgb;
	if (interpolate) {
		if (state & GX_BLOCK_TEXTURE) {
			uv = {gxGpuTextureU(a.texture), gxGpuTextureV(a.texture),
				gxGpuTextureU(b.texture), gxGpuTextureV(b.texture), gxGpuTextureU(c.texture), gxGpuTextureV(c.texture)};
			gxGpuTriangleAttributePlane(uv.data(), 0, GX_GPU_TRIANGLE_UV_COMPONENTS, determinant, a.x, a.y, b.x, b.y, c.x, c.y);
		} else uv = {};
		if (state & GX_BLOCK_SHADE) {
			rgb = {a.color & 255u, (a.color >> 8u) & 255u, (a.color >> 16u) & 255u,
				b.color & 255u, (b.color >> 8u) & 255u, (b.color >> 16u) & 255u,
				c.color & 255u, (c.color >> 8u) & 255u, (c.color >> 16u) & 255u};
			gxGpuTriangleAttributePlane(rgb.data(), 0, GX_GPU_TRIANGLE_COLOR_COMPONENTS, determinant, a.x, a.y, b.x, b.y, c.x, c.y);
		} else rgb = {};
		spans.dx = {uv[2], uv[3], rgb[3], rgb[4]};
		spans.blueDx = rgb[5];
	}
	const u32 flatColor = (state & (GX_BLOCK_MODULATE | GX_BLOCK_SHADE)) == GX_BLOCK_MODULATE ? a.color & 0xffffffu : 0u;
	if (b.y < a.y) std::swap(a, b);
	if (c.y < b.y) std::swap(b, c);
	if (b.y < a.y) std::swap(a, b);
	if (interpolate) setupSpans<true>(spans, planes, a, b, c, y, bottom, 1 + lineShift, left, right);
	else setupSpans<false>(spans, planes, a, b, c, y, bottom, 1 + lineShift, left, right);
	if (spans.count == 0) return;

	auto& blocks = software.blocks;
	const auto& handler = gxGpuTriangleHandlers[state];
	blocks.select(software, handler.output, flatColor, commands.commandMaskBitModeWord[index]);
	auto& cache = software.textureCache;
	if (state & GX_BLOCK_TEXTURE) {
		const u32 texture = commands.words[commands.commandWordStart[index] + 2u];
		cache.select(software, commands.commandDrawModeWord[index], texture, commands.commandTextureWindowWord[index], ext);
	}
	if (cache.invalidate(left, top, right, bottom, ext) && (state & GX_BLOCK_TEXTURE)) {
		cache.latch(software, left, top, right, bottom, ext,
			uv[0] + left * uv[2] + top * uv[4], uv[1] + left * uv[3] + top * uv[5], uv[2], uv[4], uv[3], uv[5]);
	}
	handler.setup(software);
}

// PCSX-ReARMed prim_try_simplify_quad_t/gt: a one-texel difference
// needs one split per plane and axis at most. Use the Q12 transition,
// not a geometric midpoint. Only the UV direction controls flips.
// As in gpulib, keep split setup out of the ordinary triangle stack frame.
BMSX_NOINLINE bool tryQuadSprite(GxGpuSoftwareState& software, const GxGpuCommandStorage& commands, size_t index,
	u32 state, const Vertex& a, const Vertex& b, const Vertex& c, const Vertex& d, i32 clipTop, i32 clipBottom) {
	const i32 dx = b.x - a.x, width = std::abs(dx), height = c.y - a.y;
	const i32 du = static_cast<i32>(gxGpuTextureU(b.texture)) - static_cast<i32>(gxGpuTextureU(a.texture));
	const i32 dv = static_cast<i32>(gxGpuTextureV(c.texture)) - static_cast<i32>(gxGpuTextureV(a.texture));
	if (std::abs(width - std::abs(du)) > 1 || std::abs(height - std::abs(dv)) > 1 || !width || height <= 0) return false;
	if (a.y != b.y || a.x != c.x || c.y != d.y || b.x != d.x) return false;
	if (gxGpuTextureV(a.texture) != gxGpuTextureV(b.texture) || gxGpuTextureU(a.texture) != gxGpuTextureU(c.texture)
		|| gxGpuTextureV(c.texture) != gxGpuTextureV(d.texture) || gxGpuTextureU(b.texture) != gxGpuTextureU(d.texture)) return false;
	// All eight gain bits affect GX modulation, not only the top five.
	if ((state & GX_BLOCK_SHADE) && (((a.color ^ b.color) | (a.color ^ c.color) | (a.color ^ d.color)) & 0xffffffu)) return false;

	const auto& origin = dx < 0 ? b : a;
	const i32 x = origin.x + gxGpuTriangleRasterShift(a.x, b.x, c.x);
	const i32 y = origin.y + gxGpuTriangleRasterShift(a.y, b.y, c.y);
	const u32 mode = commands.commandDrawModeWord[index];
	const u32 ext = commands.commandVramYAddressExtensionWord[index];
	const u32 format = gxGpuDrawModeTextureMode(mode);
	// A second triangle can sample the first one's writes. Keep separate
	// latches when the destination intersects the page or the palette.
	constexpr u32 xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u;
	const u32 yMask = gxGpuVramYAddressMask(ext) & (software.vramWordMask >> 10u);
	if (gxGpuVramRunsOverlap(y, height, gxGpuDrawModeTexturePageBaseY(mode, ext), 256u, yMask)
		&& gxGpuVramRunsOverlap(x, width, gxGpuDrawModeTexturePageBaseX(mode), 256u >> gxGpuTextureWordShift(format), xMask)) return false;
	if (format < GX_GPU_TEXTURE_MODE_DIRECT16
		&& gxGpuVramRunsOverlap(y, height, gxGpuTextureClutBaseY(a.texture, ext), 1u, yMask)
		&& gxGpuVramRunsOverlap(x, width, gxGpuTextureClutBaseX(a.texture), format == GX_GPU_TEXTURE_MODE_PALETTE4 ? 16u : 256u, xMask)) return false;

	// Both planes start at the left edge, but ABC uses the top V
	// anchor and CBD the bottom. A residual of +1/2 advances the
	// texel; -1/2 still rounds up. Even with Q12 truncation the
	// total error is below 1.5 texels (at most 256 pixels per axis).
	constexpr i32 scale = GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
	constexpr i32 half = scale >> 1;
	const i32 deltaU = dx < 0 ? -du : du;
	const i32 stepU = deltaU < 0 ? -1 : 1, stepV = dv < 0 ? -1 : 1;
	const i32 errorU = deltaU - stepU * width, errorV = dv - stepV * height;
	i32 split = width, upper = height, lower = height;
	if (errorU) {
		const i32 rate = std::abs(deltaU * scale / width - stepU * scale);
		split = 1 + (half - (errorU > 0)) / rate;
	}
	if (errorV) {
		const i32 rate = std::abs(dv * scale / height - stepV * scale);
		const i32 first = 1 + (half - (errorV > 0)) / rate;
		const i32 second = height - (half - (errorV < 0)) / rate;
		upper = std::min(first, second);
		lower = std::max(first, second);
	}

	u32 spriteMode = mode & ~(GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_X_FLIP | GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_Y_FLIP);
	if (stepU < 0) spriteMode |= GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_X_FLIP;
	if (stepV < 0) spriteMode |= GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_Y_FLIP;
	for (i32 row = 0; row < height; row = row ? height : lower) {
		const i32 end = row ? height : upper;
		const i32 v = gxGpuTextureV(origin.texture) + row * stepV + (row ? errorV : 0);
		for (i32 col = 0; col < width;) {
			const i32 right = col ? width : split;
			const i32 u = gxGpuTextureU(origin.texture) + col * stepU + (col ? errorU : 0);
			const u32 texture = gxGpuPair16(u | (v << 8), gxGpuTextureAttribute(a.texture));
			drawGxGpuSoftwareSprite<true>(software, commands, index, x + col, y + row,
				gxGpuPair16(right - col, end - row), texture, spriteMode);
			col = right;
		}
	}
	// Where rounding differs across the diagonal, let the original
	// triangles cover only the intervening rows.
	if (upper != lower) {
		const i32 top = std::max(clipTop, y + upper), bottom = std::min(clipBottom, y + lower);
		if (top < bottom) {
			drawTriangle(software, commands, index, state, a, b, c, top, bottom);
			drawTriangle(software, commands, index, state, c, b, d, top, bottom);
		}
	}
	return true;
}

} // namespace

void drawGxGpuSoftwarePolygon(GxGpuSoftwareState& software, const GxGpuCommandStorage& commands, size_t index) {
	const u32 start = commands.commandWordStart[index];
	const auto& command = GX_GPU_GP0_COMMANDS[commands.commandOpcode[index]];
	const u32 color = commands.words[start] & 0xffffffu;
	const u32 state = gxGpuBlockState(commands.commandOpcode[index], commands.commandDrawModeWord[index],
		commands.commandMaskBitModeWord[index], color);
	if (!(state & (GX_BLOCK_TEXTURE | GX_BLOCK_SHADE))) software.triangle.solid = gxGpuSoftwareRgb888WordToRgb555(color);
	const u32 offset = commands.commandDrawingOffsetWord[index];
	const i32 dx = gxGpuSigned11(offset);
	const i32 dy = gxGpuDrawingOffsetY(offset);
	const auto vertex = [&](u32 i) {
		const u32 position = start + i * command.positionStride;
		const u32 xy = commands.words[position + 1];
		return Vertex{dx + gxGpuSigned11(xy), dy + gxGpuVertexY(xy), commands.words[start + i * command.colorStride],
			(state & GX_BLOCK_TEXTURE) ? commands.words[position + 2] : 0u};
	};
	const Vertex a = vertex(0), b = vertex(1), c = vertex(2);
	const u32 ext = commands.commandVramYAddressExtensionWord[index];
	const u32 tl = commands.commandDrawingAreaTopLeftWord[index];
	const u32 br = commands.commandDrawingAreaBottomRightWord[index];
	const i32 top = gxGpuDrawingAreaTop(tl, br, ext);
	const i32 bottom = gxGpuDrawingAreaBottomExclusive(tl, br, ext);
	if (command.vertexCount == 3u) {
		drawTriangle(software, commands, index, state, a, b, c, top, bottom);
		return;
	}
	const Vertex d = vertex(3);
	if ((state & GX_BLOCK_TEXTURE) && !gxGpuDrawModeDitherEnabled(commands.commandDrawModeWord[index])
		&& tryQuadSprite(software, commands, index, state, a, b, c, d, top, bottom)) return;
	drawTriangle(software, commands, index, state, a, b, c, top, bottom);
	drawTriangle(software, commands, index, state, c, b, d, top, bottom);
}

} // namespace bmsx
