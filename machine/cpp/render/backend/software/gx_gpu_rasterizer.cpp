#include "render/backend/software/gx_gpu_rasterizer.h"

#include "machine/devices/gx/gpu_command_storage.h"
#include "render/backend/gx_gpu_render_rules.h"
#include "render/backend/software/gx_gpu_span.h"
#include "render/backend/software/gx_gpu_texels.h"
#include "render/backend/software/gx_gpu_vram.h"

namespace bmsx {

namespace {

inline i32 absI32(i32 value) {
	return value < 0 ? -value : value;
}

constexpr i32 kGxGpuSoftwareLineRGBScale = 0x1000;
constexpr i32 kGxGpuSoftwareLineRGBHalf = 0x800;

inline i32 lineMakeFixedRgb(u32 value) {
	return static_cast<i32>(value) * kGxGpuSoftwareLineRGBScale + kGxGpuSoftwareLineRGBHalf;
}

inline i32 lineDivideFixedRgbDelta(u32 value1, u32 value0, i32 steps) {
	return ((static_cast<i32>(value1) - static_cast<i32>(value0)) * kGxGpuSoftwareLineRGBScale) / steps;
}

inline u32 lineFixedRgbToByte(i32 value) {
	return static_cast<u32>(static_cast<u8>(value / kGxGpuSoftwareLineRGBScale));
}

inline u32 colorR8(u32 colorWord) {
	return colorWord & 0xffu;
}

inline u32 colorG8(u32 colorWord) {
	return (colorWord >> 8u) & 0xffu;
}

inline u32 colorB8(u32 colorWord) {
	return (colorWord >> 16u) & 0xffu;
}

template<u32 TextureMode, typename Draw>
inline void dispatchGxGpuSoftwareTextureFlags(
	bool rawTextureEnabled,
	bool semiTransparencyEnabled,
	Draw& draw) {
	if (rawTextureEnabled) {
		if (semiTransparencyEnabled) {
			draw.template operator()<TextureMode, true, true>();
		} else {
			draw.template operator()<TextureMode, true, false>();
		}
	} else if (semiTransparencyEnabled) {
		draw.template operator()<TextureMode, false, true>();
	} else {
		draw.template operator()<TextureMode, false, false>();
	}
}

template<typename Draw>
inline void dispatchGxGpuSoftwareTextureState(
	u32 textureMode,
	bool rawTextureEnabled,
	bool semiTransparencyEnabled,
	Draw& draw) {
	switch (textureMode) {
		case GX_GPU_TEXTURE_MODE_PALETTE4:
			dispatchGxGpuSoftwareTextureFlags<GX_GPU_TEXTURE_MODE_PALETTE4>(
				rawTextureEnabled, semiTransparencyEnabled, draw);
			return;
		case GX_GPU_TEXTURE_MODE_PALETTE8:
			dispatchGxGpuSoftwareTextureFlags<GX_GPU_TEXTURE_MODE_PALETTE8>(
				rawTextureEnabled, semiTransparencyEnabled, draw);
			return;
		default:
			dispatchGxGpuSoftwareTextureFlags<GX_GPU_TEXTURE_MODE_DIRECT16>(
				rawTextureEnabled, semiTransparencyEnabled, draw);
			return;
	}
}

} // namespace

void drawGxGpuSoftwareRectangle(
	GxGpuSoftwareState& software,
	const GxGpuCommandStorage& commandBuffer,
	size_t commandIndex,
	i32 x0,
	i32 y0,
	u32 width,
	u32 height,
	u32 colorWord) {
	const u32 topLeftWord = commandBuffer.commandDrawingAreaTopLeftWord[commandIndex];
	const u32 bottomRightWord = commandBuffer.commandDrawingAreaBottomRightWord[commandIndex];
	const u32 vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const i32 areaLeft = static_cast<i32>(gxGpuDrawingAreaLeft(topLeftWord, bottomRightWord));
	const i32 areaTop = static_cast<i32>(gxGpuDrawingAreaTop(topLeftWord, bottomRightWord, vramYAddressExtensionWord));
	const i32 areaRight = static_cast<i32>(gxGpuDrawingAreaRightExclusive(topLeftWord, bottomRightWord));
	const i32 areaBottom = static_cast<i32>(gxGpuDrawingAreaBottomExclusive(topLeftWord, bottomRightWord, vramYAddressExtensionWord));
	const i32 left = x0 > areaLeft ? x0 : areaLeft;
	const i32 top = y0 > areaTop ? y0 : areaTop;
	const i32 rectangleRight = x0 + static_cast<i32>(width);
	const i32 rectangleBottom = y0 + static_cast<i32>(height);
	const i32 right = rectangleRight < areaRight ? rectangleRight : areaRight;
	const i32 bottom = rectangleBottom < areaBottom ? rectangleBottom : areaBottom;
	if (left >= right || top >= bottom) return;
	software.textureCache.invalidate(left, top, right, bottom, vramYAddressExtensionWord);
	const u32 opcode = commandBuffer.commandOpcode[commandIndex];
	const u32 drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	const bool blendEnabled = gxGpuCommandSemiTransparencyEnabled(opcode);
	const u32 blendMode = gxGpuDrawModeTransparencyMode(drawModeWord);
	const u32 maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const bool checkMaskBit = gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	const bool setMaskBit = gxGpuMaskBitSetWhileDrawing(maskBitModeWord);
	const i32 skippedLineParity = static_cast<i32>(commandBuffer.commandSkippedLineParity[commandIndex]);
	const GxGpuSoftwareColorSpan span{
		colorR8(colorWord) << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS,
		colorG8(colorWord) << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS,
		colorB8(colorWord) << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS,
		0u, 0u, 0u, blendMode, checkMaskBit, setMaskBit};
	for (i32 y = top; y < bottom; y += 1) {
		if ((y & 1) == skippedLineParity) {
			continue;
		}
		if (blendEnabled) {
			gxGpuSoftwareWriteColorSpan<false, false, true>(software, left, y, right - left, span);
		} else {
			gxGpuSoftwareWriteColorSpan<false, false, false>(software, left, y, right - left, span);
		}
	}
}

namespace {

template<u32 TextureMode, bool RawTextureEnabled, bool SemiTransparencyEnabled>
void drawGxGpuSoftwareTexturedRectangleImpl(
	GxGpuSoftwareState& software,
	const GxGpuCommandStorage& commandBuffer,
	size_t commandIndex,
	u32 drawModeWord,
	i32 x0,
	i32 y0,
	u32 width,
	u32 height,
	u32 colorWord,
	u32 textureWord) {
	const u32 topLeftWord = commandBuffer.commandDrawingAreaTopLeftWord[commandIndex];
	const u32 bottomRightWord = commandBuffer.commandDrawingAreaBottomRightWord[commandIndex];
	const u32 vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const i32 areaLeft = static_cast<i32>(gxGpuDrawingAreaLeft(topLeftWord, bottomRightWord));
	const i32 areaTop = static_cast<i32>(gxGpuDrawingAreaTop(topLeftWord, bottomRightWord, vramYAddressExtensionWord));
	const i32 areaRight = static_cast<i32>(gxGpuDrawingAreaRightExclusive(topLeftWord, bottomRightWord));
	const i32 areaBottom = static_cast<i32>(gxGpuDrawingAreaBottomExclusive(topLeftWord, bottomRightWord, vramYAddressExtensionWord));
	const i32 left = x0 > areaLeft ? x0 : areaLeft;
	const i32 top = y0 > areaTop ? y0 : areaTop;
	const i32 rectangleRight = x0 + static_cast<i32>(width);
	const i32 rectangleBottom = y0 + static_cast<i32>(height);
	const i32 right = rectangleRight < areaRight ? rectangleRight : areaRight;
	const i32 bottom = rectangleBottom < areaBottom ? rectangleBottom : areaBottom;
	if (left >= right || top >= bottom) return;
	const bool xFlip = gxGpuDrawModeTextureRectangleXFlip(drawModeWord);
	const bool yFlip = gxGpuDrawModeTextureRectangleYFlip(drawModeWord);
	const i32 baseU = static_cast<i32>(gxGpuTextureU(textureWord));
	const i32 baseV = static_cast<i32>(gxGpuTextureV(textureWord));
	const u32 textureWindowWord = commandBuffer.commandTextureWindowWord[commandIndex];
	const u32 blendMode = gxGpuDrawModeTransparencyMode(drawModeWord);
	const u32 maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const bool checkMaskBit = gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	const bool setMaskBit = gxGpuMaskBitSetWhileDrawing(maskBitModeWord);
	const i32 skippedLineParity = static_cast<i32>(commandBuffer.commandSkippedLineParity[commandIndex]);
	const GxGpuSoftwareColorSpan span{
		colorR8(colorWord) << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS,
		colorG8(colorWord) << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS,
		colorB8(colorWord) << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS,
		0u, 0u, 0u, blendMode, checkMaskBit, setMaskBit};
	const i32 uStep = xFlip ? -1 : 1;
	const i32 vStep = yFlip ? -1 : 1;
	const i32 firstU = baseU + (left - x0) * uStep;
	i32 v = baseV + (top - y0) * vStep;
	auto& cache = software.textureCache;
	cache.select(software, drawModeWord, textureWord, textureWindowWord, vramYAddressExtensionWord);
	cache.latch(software, left, top, right, bottom, vramYAddressExtensionWord,
		static_cast<u32>(firstU) * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, static_cast<u32>(v) * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
		static_cast<u32>(uStep) * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, 0u, 0u, static_cast<u32>(vStep) * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE);
	const GxGpuSoftwareRectangleTexture<TextureMode> texture(cache, uStep);
	for (i32 y = top; y < bottom; y += 1, v += vStep) {
		if ((y & 1) == skippedLineParity) {
			continue;
		}
		GxGpuSoftwareRectangleTexels<TextureMode> texels{texture, firstU, v};
		gxGpuSoftwareWriteTexturedSpan<RawTextureEnabled, SemiTransparencyEnabled, false, false>(
			software, left, y, right - left, span, texels);
	}
}

} // namespace

void drawGxGpuSoftwareTexturedRectangle(
	GxGpuSoftwareState& software,
	const GxGpuCommandStorage& commandBuffer,
	size_t commandIndex,
	i32 x0,
	i32 y0,
	u32 width,
	u32 height,
	u32 colorWord,
	u32 textureWord) {
	const u32 opcode = commandBuffer.commandOpcode[commandIndex];
	const u32 drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	auto draw = [&]<u32 TextureMode, bool RawTextureEnabled, bool SemiTransparencyEnabled>() {
		drawGxGpuSoftwareTexturedRectangleImpl<
			TextureMode,
			RawTextureEnabled,
			SemiTransparencyEnabled>(
			software,
			commandBuffer,
			commandIndex,
			drawModeWord,
			x0,
			y0,
			width,
			height,
			colorWord,
			textureWord);
	};
	dispatchGxGpuSoftwareTextureState(
		gxGpuDrawModeTextureMode(drawModeWord),
		gxGpuCommandRawTextureEnabled(opcode),
		gxGpuCommandSemiTransparencyEnabled(opcode),
		draw);
}

void drawGxGpuSoftwareLineSegment(
	GxGpuSoftwareState& software,
	const GxGpuCommandStorage& commandBuffer,
	size_t commandIndex,
	i32 x0,
	i32 y0,
	u32 color0,
	i32 x1,
	i32 y1,
	u32 color1) {
	if (gxGpuSegmentExceedsPrimitiveSize(x0, y0, x1, y1)) {
		return;
	}
	const u32 topLeftWord = commandBuffer.commandDrawingAreaTopLeftWord[commandIndex];
	const u32 bottomRightWord = commandBuffer.commandDrawingAreaBottomRightWord[commandIndex];
	const u32 vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const i32 areaLeft = static_cast<i32>(gxGpuDrawingAreaLeft(topLeftWord, bottomRightWord));
	const i32 areaTop = static_cast<i32>(gxGpuDrawingAreaTop(topLeftWord, bottomRightWord, vramYAddressExtensionWord));
	const i32 areaRight = static_cast<i32>(gxGpuDrawingAreaRightExclusive(topLeftWord, bottomRightWord));
	const i32 areaBottom = static_cast<i32>(gxGpuDrawingAreaBottomExclusive(topLeftWord, bottomRightWord, vramYAddressExtensionWord));
	if (areaLeft >= areaRight || areaTop >= areaBottom) return;
	if (x0 > x1) {
		const i32 swapX = x0;
		const i32 swapY = y0;
		const u32 swapColor = color0;
		x0 = x1;
		y0 = y1;
		color0 = color1;
		x1 = swapX;
		y1 = swapY;
		color1 = swapColor;
	}
	const u32 opcode = commandBuffer.commandOpcode[commandIndex];
	const u32 drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	const bool blendEnabled = gxGpuCommandSemiTransparencyEnabled(opcode);
	const u32 blendMode = gxGpuDrawModeTransparencyMode(drawModeWord);
	const bool ditherEnabled = gxGpuDrawModeDitherEnabled(drawModeWord);
	const u32 maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const bool checkMaskBit = gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	const bool setMaskBit = gxGpuMaskBitSetWhileDrawing(maskBitModeWord);
	const i32 skippedLineParity = static_cast<i32>(commandBuffer.commandSkippedLineParity[commandIndex]);
	// The major axis advances one pixel per step. The minor axis advances when
	// its error passes half a pixel; on an exact tie Y advances and X holds.
	const i32 deltaX = x1 - x0;
	const i32 absDy = absI32(y1 - y0);
	const i32 yDirection = y1 < y0 ? -1 : 1;
	const bool xMajor = deltaX >= absDy;
	const i32 steps = xMajor ? deltaX : absDy;
	const i32 errorStep = 2 * (xMajor ? absDy : deltaX);
	const i32 errorPeriod = 2 * steps;
	const i32 errorLimit = xMajor ? errorPeriod : errorPeriod + 1;
	// Coordinates wrap at eleven signed bits. Only a segment that stays inside
	// that range can be cut to the drawing area before it is walked.
	const i32 minY = y0 < y1 ? y0 : y1;
	const i32 maxY = y0 > y1 ? y0 : y1;
	const bool wraps = x0 < -1024 || x1 > 1023 || minY < -1024 || maxY > 1023;
	i32 firstStep = 0;
	i32 lastStep = steps;
	if (!wraps) {
		const i32 before = xMajor ? areaLeft - x0 : (yDirection > 0 ? areaTop - y0 : y0 - (areaBottom - 1));
		const i32 through = xMajor ? areaRight - 1 - x0 : (yDirection > 0 ? areaBottom - 1 - y0 : y0 - areaTop);
		if (before > firstStep) firstStep = before;
		if (through < lastStep) lastStep = through;
		if (firstStep > lastStep) return;
	}
	if (wraps) {
		software.textureCache.invalidate(areaLeft, areaTop, areaRight, areaBottom, vramYAddressExtensionWord);
	} else {
		const i32 left = std::max(x0, areaLeft);
		const i32 top = std::max(minY, areaTop);
		const i32 right = std::min(x1 + 1, areaRight);
		const i32 bottom = std::min(maxY + 1, areaBottom);
		if (left >= right || top >= bottom) return;
		software.textureCache.invalidate(left, top, right, bottom, vramYAddressExtensionWord);
	}
	i32 x = x0;
	i32 y = y0;
	i32 error = steps;
	if (firstStep != 0) {
		const i32 total = steps + firstStep * errorStep;
		i32 crossings = total / errorPeriod;
		error = total - crossings * errorPeriod;
		if (!xMajor && error == 0) {
			crossings -= 1;
			error = errorPeriod;
		}
		if (xMajor) {
			x += firstStep;
			y += yDirection * crossings;
		} else {
			y += yDirection * firstStep;
			x += crossings;
		}
	}
	const i32 majorXStep = xMajor ? 1 : 0;
	const i32 majorYStep = xMajor ? 0 : yDirection;
	const i32 minorXStep = xMajor ? 0 : 1;
	const i32 minorYStep = xMajor ? yDirection : 0;
	const u32 r0 = colorR8(color0);
	const u32 g0 = colorG8(color0);
	const u32 b0 = colorB8(color0);
	auto walk = [&]<bool Wraps, bool Plain>() {
		i32 rStep = 0;
		i32 gStep = 0;
		i32 bStep = 0;
		if (!Plain && steps != 0) {
			rStep = lineDivideFixedRgbDelta(colorR8(color1), r0, steps);
			gStep = lineDivideFixedRgbDelta(colorG8(color1), g0, steps);
			bStep = lineDivideFixedRgbDelta(colorB8(color1), b0, steps);
		}
		i32 currentR = lineMakeFixedRgb(r0) + firstStep * rStep;
		i32 currentG = lineMakeFixedRgb(g0) + firstStep * gStep;
		i32 currentB = lineMakeFixedRgb(b0) + firstStep * bStep;
		const u16 plainWord = static_cast<u16>((r0 >> 3u) | ((g0 >> 3u) << 5u) | ((b0 >> 3u) << 10u) | (setMaskBit ? 0x8000u : 0u));
		for (i32 step = firstStep; step <= lastStep; step += 1) {
			const i32 pixelX = Wraps ? gxGpuSigned11(static_cast<u32>(x)) : x;
			const i32 pixelY = Wraps ? gxGpuSigned11(static_cast<u32>(y)) : y;
			if (pixelX >= areaLeft && pixelY >= areaTop && pixelX < areaRight && pixelY < areaBottom && (pixelY & 1) != skippedLineParity) {
				if constexpr (Plain) {
					software.vram[gxGpuSoftwareVramIndex(software, pixelX, pixelY)] = plainWord;
				} else {
					gxGpuSoftwareWriteRenderVramPixel(
						software,
						pixelX,
						pixelY,
						lineFixedRgbToByte(currentR),
						lineFixedRgbToByte(currentG),
						lineFixedRgbToByte(currentB),
						ditherEnabled,
						blendEnabled,
						blendMode,
						checkMaskBit,
						setMaskBit);
				}
			}
			x += majorXStep;
			y += majorYStep;
			error += errorStep;
			if (error >= errorLimit) {
				error -= errorPeriod;
				x += minorXStep;
				y += minorYStep;
			}
			currentR += rStep;
			currentG += gStep;
			currentB += bStep;
		}
	};
	const bool plain = color0 == color1 && !ditherEnabled && !blendEnabled && !checkMaskBit;
	if (wraps) {
		if (plain) walk.template operator()<true, true>();
		else walk.template operator()<true, false>();
	} else if (plain) {
		walk.template operator()<false, true>();
	} else {
		walk.template operator()<false, false>();
	}
}

} // namespace bmsx
