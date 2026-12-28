#include "render/backend/software/gx_gpu_triangle.h"

#include "machine/devices/gx/gpu_command_storage.h"
#include "render/backend/software/gx_gpu_blocks.h"
#include "render/backend/software/gx_gpu_state.h"
#include "render/backend/software/gx_gpu_vram.h"

#include <algorithm>
#include <bit>
#if defined(__ARM_NEON)
#include <arm_neon.h>
#endif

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
	i64 value;
	i64 step;
	Edge(const Vertex& a, const Vertex& b, i32 top) {
		const i32 height = b.y - a.y;
		const i64 reciprocal = kEdgeReciprocal[height];
		step = (b.x - a.x) * reciprocal;
		value = (height * a.x + height - 1) * reciprocal + (top - a.y) * step;
	}
};

struct TrianglePlanes {
	std::array<u32, GX_GPU_TRIANGLE_UV_COMPONENTS * GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES> uv{};
	std::array<u32, GX_GPU_TRIANGLE_COLOR_COMPONENTS * GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES> rgb{};
};

template<bool Interpolate>
void setupSpans(GxGpuTriangleSpans& spans, const TrianglePlanes& planes,
	Edge left, Edge right, i32 y, i32 bottom, i32 firstX, i32 lastX, i32 skippedLineParity) {
	const auto& uv = planes.uv;
	const auto& rgb = planes.rgb;
	const i32 stride = skippedLineParity == GX_GPU_SKIPPED_LINE_NONE ? 1 : 2;
	if ((y & 1) == skippedLineParity) {
		++y;
		left.value += left.step;
		right.value += right.step;
	}
	left.step *= stride;
	right.step *= stride;
	// Step U,V,R,G as one vector down the two edges. Add the aligned
	// horizontal displacement only for spans which survive clipping.
#if defined(__ARM_NEON)
	const uint32x4_t dx = vld1q_u32(spans.dx.data());
	const auto vertical = vcombine_u32(vld1_u32(&uv[4]), vld1_u32(&rgb[6]));
	const auto origin = vcombine_u32(vld1_u32(&uv[0]), vld1_u32(&rgb[0]));
	auto next = vmlaq_n_u32(origin, vertical, y);
	const auto dy = vmulq_n_u32(vertical, stride);
#endif
	u32 nextBlue = rgb[2] + y * rgb[8];
	const u32 blueStep = stride * rgb[8];
	for (; y < bottom; y += stride, left.value += left.step, right.value += right.step) {
#if defined(__ARM_NEON)
		const auto uvrg = next;
		next = vaddq_u32(next, dy);
#endif
		const u32 blue = nextBlue;
		nextBlue += blueStep;
		const i32 x0 = std::max(firstX, static_cast<i32>(left.value >> 32));
		const i32 x1 = std::min(lastX, static_cast<i32>(right.value >> 32));
		if (x0 >= x1) continue;
		const u32 row = spans.count++;
		spans.edges[row] = {
			static_cast<u16>(x0), static_cast<u16>(x1),
			static_cast<u16>((0xffu << (((x1 - 1) & 7) + 1)) & 0xffu), static_cast<u16>(y),
		};
		if constexpr (!Interpolate) continue;
		const u32 x = static_cast<u32>(x0) & ~7u;
#if defined(__ARM_NEON)
		vst1q_u32(spans.uvrg[row].data(), vmlaq_n_u32(uvrg, dx, x));
#else
		spans.uvrg[row] = {
			uv[0] + y * uv[4] + x * uv[2], uv[1] + y * uv[5] + x * uv[3],
			rgb[0] + y * rgb[6] + x * rgb[3], rgb[1] + y * rgb[7] + x * rgb[4],
		};
#endif
		spans.blue[row] = blue + x * rgb[5];
	}
}

void drawTriangle(GxGpuSoftwareState& software, const GxGpuCommandStorage& commands, size_t index,
	u32 state, Vertex a, Vertex b, Vertex c) {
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
	const i32 top = std::max<i32>(gxGpuDrawingAreaTop(tl, br, ext), std::min({a.y, b.y, c.y}));
	const i32 bottom = std::min<i32>(gxGpuDrawingAreaBottomExclusive(tl, br, ext), std::max({a.y, b.y, c.y}));
	if (left >= right || top >= bottom) return;

	// GX anchors its Q12 planes in command order, before Y sorting.
	TrianglePlanes planes;
	auto& uv = planes.uv;
	auto& rgb = planes.rgb;
	if (state & GX_BLOCK_TEXTURE) {
		uv = {gxGpuTextureU(a.texture), gxGpuTextureV(a.texture),
			gxGpuTextureU(b.texture), gxGpuTextureV(b.texture), gxGpuTextureU(c.texture), gxGpuTextureV(c.texture)};
		gxGpuTriangleAttributePlane(uv.data(), 0, GX_GPU_TRIANGLE_UV_COMPONENTS, determinant, a.x, a.y, b.x, b.y, c.x, c.y);
	}
	if (state & GX_BLOCK_SHADE) {
		rgb = {a.color & 255u, (a.color >> 8u) & 255u, (a.color >> 16u) & 255u,
			b.color & 255u, (b.color >> 8u) & 255u, (b.color >> 16u) & 255u,
			c.color & 255u, (c.color >> 8u) & 255u, (c.color >> 16u) & 255u};
		gxGpuTriangleAttributePlane(rgb.data(), 0, GX_GPU_TRIANGLE_COLOR_COMPONENTS, determinant, a.x, a.y, b.x, b.y, c.x, c.y);
	}
	const u32 flatColor = (state & (GX_BLOCK_MODULATE | GX_BLOCK_SHADE)) == GX_BLOCK_MODULATE ? a.color & 0xffffffu : 0u;
	if (b.y < a.y) std::swap(a, b);
	if (c.y < b.y) std::swap(b, c);
	if (b.y < a.y) std::swap(a, b);
	const bool majorLeft = (b.x - a.x) * (c.y - a.y) > (c.x - a.x) * (b.y - a.y);
	auto& spans = software.triangle;
	spans.dx = {uv[2], uv[3], rgb[3], rgb[4]};
	spans.blueDx = rgb[5];
	spans.count = 0;
	const i32 skipped = commands.commandSkippedLineParity[index];
	auto emit = [&](const Vertex& from, const Vertex& to, i32 first, i32 end) {
		const Edge major{a, c, first};
		const Edge minor{from, to, first};
		const auto& leftEdge = majorLeft ? major : minor;
		const auto& rightEdge = majorLeft ? minor : major;
		if (state & (GX_BLOCK_TEXTURE | GX_BLOCK_SHADE))
			setupSpans<true>(spans, planes, leftEdge, rightEdge, first, end, left, right, skipped);
		else
			setupSpans<false>(spans, planes, leftEdge, rightEdge, first, end, left, right, skipped);
	};
	if (top < b.y) emit(a, b, top, std::min(b.y, bottom));
	if (b.y < bottom) emit(b, c, std::max(top, b.y), bottom);
	if (spans.count == 0) return;

	auto& blocks = software.blocks;
	const auto& handler = gxGpuTriangleHandlers[state];
	blocks.select(software, handler.output, flatColor, commands.commandMaskBitModeWord[index]);
	auto& cache = software.textureCache;
	if (state & GX_BLOCK_TEXTURE) {
		const u32 texture = commands.words[commands.commandWordStart[index] + 2u];
		cache.select(software, commands.commandDrawModeWord[index], texture, commands.commandTextureWindowWord[index], ext);
		cache.latch(software, left, top, right, bottom, ext,
			uv[0] + left * uv[2] + top * uv[4], uv[1] + left * uv[3] + top * uv[5], uv[2], uv[4], uv[3], uv[5]);
	} else {
		cache.invalidate(left, top, right, bottom, ext);
	}
	handler.setup(software);
}

} // namespace

void drawGxGpuSoftwarePolygon(GxGpuSoftwareState& software, const GxGpuCommandStorage& commands, size_t index) {
	const u32 start = commands.commandWordStart[index];
	const u32 record = commands.commandDrawIndex[index];
	const u32 color = commands.words[start] & 0xffffffu;
	const u32 state = gxGpuBlockState(commands.commandOpcode[index], commands.commandDrawModeWord[index],
		commands.commandMaskBitModeWord[index], true, color);
	if (!(state & (GX_BLOCK_TEXTURE | GX_BLOCK_SHADE))) software.triangle.solid = gxGpuSoftwareRgb888WordToRgb555(color);
	const u32 offset = commands.commandDrawingOffsetWord[index];
	const i32 dx = gxGpuSigned11(offset);
	const i32 dy = gxGpuDrawingOffsetY(offset);
	const auto vertex = [&](u32 i) {
		const u32 position = start + i * commands.drawPositionStride[record];
		const u32 xy = commands.words[position + 1];
		return Vertex{dx + gxGpuSigned11(xy), dy + gxGpuVertexY(xy), commands.words[start + i * commands.drawColorStride[record]],
			(state & GX_BLOCK_TEXTURE) ? commands.words[position + 2] : 0u};
	};
	const Vertex a = vertex(0), b = vertex(1), c = vertex(2);
	drawTriangle(software, commands, index, state, a, b, c);
	if (commands.drawVertexCount[record] == 4u) drawTriangle(software, commands, index, state, c, b, vertex(3));
}

} // namespace bmsx
