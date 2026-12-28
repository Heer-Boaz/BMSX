#include "render/backend/software/gx_gpu_line.h"

#include "machine/devices/gx/gpu_command_storage.h"
#include "render/backend/gx_gpu_render_rules.h"
#include "render/backend/software/gx_gpu_vram.h"

#include <algorithm>
#include <array>
#include <cstdlib>
#include <utility>

namespace bmsx {

namespace {

constexpr i32 pitch = GX_GPU_VRAM_X_ADDRESS_PERIOD;

// PCSX-ReARMed's line dispatch: shade, dither, mask test and opaque / four
// blend modes. Only the pixel loop is specialized, not clipping and setup.
template<size_t State>
void drawLineSpan(GxGpuSoftwareState& software, u16 mask, i32 skip, u32 color0, u32 color1,
	i32 steps, i32 first, i32 last, i32 address, i32 majorStep, i32 minorStep, i32 error, i32 errorStep) {
	constexpr bool shaded = (State & 1u) != 0;
	constexpr bool dithered = (State & 2u) != 0;
	constexpr u16 check = (State & 4u) ? 0x8000u : 0u;
	constexpr bool blend = (State >> 3u) != 0;
	constexpr u32 mode = blend ? (State >> 3u) - 1u : 0u;
	constexpr i32 fraction = GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
	constexpr i32 half = GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE >> 1;
	const u16 plain = gxGpuSoftwareRgb888WordToRgb555(color0);
	i32 r = color0 & 255u;
	i32 g = (color0 >> 8u) & 255u;
	i32 b = (color0 >> 16u) & 255u;
	i32 dr = 0, dg = 0, db = 0;
	if (shaded && steps != 0) {
		dr = ((static_cast<i32>(color1 & 255u) - r) << fraction) / steps;
		dg = ((static_cast<i32>((color1 >> 8u) & 255u) - g) << fraction) / steps;
		db = ((static_cast<i32>((color1 >> 16u) & 255u) - b) << fraction) / steps;
	}
	r = (r << fraction) + half + first * dr;
	g = (g << fraction) + half + first * dg;
	b = (b << fraction) + half + first * db;

	for (i32 i = first; i <= last; ++i) {
		if ((address & pitch) != skip) {
			const u32 dither = dithered ? gxGpuSoftwareDitherOffset(address, address >> 10) : 0u;
			const u16 pixel = shaded || dithered
				? gxGpuSoftwareShadeRgb555(r >> fraction, g >> fraction, b >> fraction, dither)
				: plain;
			gxGpuSoftwareWriteRgb555(software.vram[address & software.vramWordMask], pixel, blend, mode, check, mask);
		}
		address += majorStep;
		error += errorStep;
		if (error >= 2 * steps) {
			error -= 2 * steps;
			address += minorStep;
		}
		r += dr;
		g += dg;
		b += db;
	}
}

constexpr auto lineHandlers = []<size_t... State>(std::index_sequence<State...>) {
	return std::array{&drawLineSpan<State>...};
}(std::make_index_sequence<40>{});

} // namespace

void drawGxGpuSoftwareLine(GxGpuSoftwareState& software, const GxGpuCommandStorage& commandBuffer, size_t commandIndex) {
	const u32 topLeft = commandBuffer.commandDrawingAreaTopLeftWord[commandIndex];
	const u32 bottomRight = commandBuffer.commandDrawingAreaBottomRightWord[commandIndex];
	const u32 ext = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const i32 areaLeft = gxGpuDrawingAreaLeft(topLeft, bottomRight);
	const i32 areaTop = gxGpuDrawingAreaTop(topLeft, bottomRight, ext);
	const i32 areaRight = static_cast<i32>(gxGpuDrawingAreaRightExclusive(topLeft, bottomRight)) - 1;
	const i32 areaBottom = static_cast<i32>(gxGpuDrawingAreaBottomExclusive(topLeft, bottomRight, ext)) - 1;
	if (areaLeft > areaRight || areaTop > areaBottom) return;

	const u32 opcode = commandBuffer.commandOpcode[commandIndex];
	const u32 drawMode = commandBuffer.commandDrawModeWord[commandIndex];
	const u32 maskWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const auto draw = lineHandlers[(gxGpuCommandGouraud(opcode) ? 1u : 0u)
		| (gxGpuDrawModeDitherEnabled(drawMode) ? 2u : 0u)
		| (gxGpuMaskBitCheckBeforeDraw(maskWord) ? 4u : 0u)
		| (gxGpuCommandSemiTransparencyEnabled(opcode) ? (1u + gxGpuDrawModeTransparencyMode(drawMode)) << 3u : 0u)];
	const u16 mask = gxGpuMaskBitSetWhileDrawing(maskWord) ? 0x8000u : 0u;
	const i32 skip = commandBuffer.commandSkippedLineParity[commandIndex] * pitch;
	const u32 record = commandBuffer.commandDrawIndex[commandIndex];
	const u32 positionStride = commandBuffer.drawPositionStride[record];
	const u32 colorStride = commandBuffer.drawColorStride[record];
	const u32 offset = commandBuffer.commandDrawingOffsetWord[commandIndex];
	const i32 dx = gxGpuSigned11(offset);
	const i32 dy = gxGpuDrawingOffsetY(offset);
	const u32* words = commandBuffer.words.data() + commandBuffer.commandWordStart[commandIndex];
	u32 color = words[0];
	i32 x = dx + gxGpuSigned11(words[1]);
	i32 y = dy + gxGpuVertexY(words[1]);
	for (u32 vertex = 1; vertex < commandBuffer.drawVertexCount[record]; ++vertex) {
		const u32 xy = words[1 + vertex * positionStride];
		i32 x0 = x, y0 = y;
		u32 color0 = color;
		x = dx + gxGpuSigned11(xy);
		y = dy + gxGpuVertexY(xy);
		color = words[vertex * colorStride];
		const i32 width = std::abs(x - x0);
		const i32 height = std::abs(y - y0);
		if (width >= GX_GPU_MAX_PRIMITIVE_WIDTH || height >= GX_GPU_MAX_PRIMITIVE_HEIGHT) continue;

		// At most one signed-11 window intersects a legal primitive. Order
		// non-point segments as DrawLine does, including vertical gradients.
		i32 x1 = x, y1 = y;
		u32 color1 = color;
		const i32 steps = std::max(width, height);
		if (x0 >= x1 && steps != 0) {
			std::swap(x0, x1);
			std::swap(y0, y1);
			std::swap(color0, color1);
		}
		const i32 shiftX = gxGpuTriangleRasterShift(x0, x1, x1);
		const i32 shiftY = gxGpuTriangleRasterShift(y0, y1, y1);
		x0 += shiftX;
		x1 += shiftX;
		y0 += shiftY;
		y1 += shiftY;
		const i32 left = std::max(x0, areaLeft);
		const i32 top = std::max(std::min(y0, y1), areaTop);
		const i32 right = std::min(x1, areaRight);
		const i32 bottom = std::min(std::max(y0, y1), areaBottom);
		if (left > right || top > bottom) continue;

		// Minor-axis crossings at step i = (bias + i * errorStep) / period.
		// Y wins an exact tie, X holds. Invert that same rule at each clip edge.
		const bool xMajor = width > height;
		const i32 minor = std::min(width, height);
		const i32 errorStep = 2 * minor;
		const i32 period = 2 * steps;
		const i32 bias = xMajor ? steps : steps - 1;
		const i32 yFirst = y1 < y0 ? y0 - bottom : top - y0;
		const i32 yLast = y1 < y0 ? y0 - top : bottom - y0;
		i32 first = xMajor ? left - x0 : yFirst;
		i32 last = xMajor ? right - x0 : yLast;
		const i32 minorFirst = xMajor ? yFirst : left - x0;
		const i32 minorLast = xMajor ? yLast : right - x0;
		if (minorFirst != 0) first = std::max(first, 1 + (minorFirst * period - bias - 1) / errorStep);
		if (minorLast < minor) last = std::min(last, ((minorLast + 1) * period - bias - 1) / errorStep);
		if (first > last) continue;

		const i32 total = bias + first * errorStep;
		const i32 crossings = first == 0 ? 0 : total / period;
		const i32 rowStep = y1 < y0 ? -pitch : pitch;
		const i32 majorStep = xMajor ? 1 : rowStep;
		const i32 minorStep = xMajor ? rowStep : 1;
		const i32 address = x0 + y0 * pitch + first * majorStep + crossings * minorStep;
		software.textureCache.invalidate(left, top, right + 1, bottom + 1, ext);
		draw(software, mask, skip, color0, color1, steps, first, last, address, majorStep, minorStep,
			total - crossings * period, errorStep);
	}
}

} // namespace bmsx
