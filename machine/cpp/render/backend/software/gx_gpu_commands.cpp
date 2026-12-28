#include "render/backend/software/gx_gpu_commands.h"

#include "machine/devices/gx/gpu_command_storage.h"
#include "render/backend/gx_gpu_render_rules.h"
#include "render/backend/gx_gpu_upload_profile.h"
#include "render/backend/software/gx_gpu_line.h"
#include "render/backend/software/gx_gpu_sprite.h"
#include "render/backend/software/gx_gpu_triangle.h"
#include "render/backend/software/gx_gpu_vram.h"

#include <chrono>

namespace bmsx {
namespace {

void executeFillRectangle(
	GxGpuSoftwareState& software,
	const GxGpuCommandStorage& commandBuffer,
	size_t commandIndex) {
	const u32 wordStart = commandBuffer.commandWordStart[commandIndex];
	const u16 colorWord = gxGpuSoftwareRgb888WordToRgb555(commandBuffer.words[wordStart]);
	const u32 xyWord = commandBuffer.words[wordStart + 1u];
	const u32 sizeWord = commandBuffer.words[wordStart + 2u];
	const u32 vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const i32 x = static_cast<i32>(gxGpuFillX(xyWord));
	const u32 y = gxGpuTransferY(xyWord, vramYAddressExtensionWord);
	const u32 width = gxGpuFillWidth(sizeWord);
	const u32 first = std::min(width, GX_GPU_VRAM_X_ADDRESS_PERIOD - static_cast<u32>(x));
	const i32 height = static_cast<i32>(gxGpuFillHeight(sizeWord));
	const i32 skippedLineParity = static_cast<i32>(commandBuffer.commandSkippedLineParity[commandIndex]);
	if (width == 0u || height == 0) return;
	software.textureCache.invalidate(x, y, x + width, y + height, vramYAddressExtensionWord);
	for (i32 row = 0; row < height; row += 1) {
		const u32 targetY = gxGpuVramYAddress(y + static_cast<u32>(row), vramYAddressExtensionWord);
		if (static_cast<i32>(targetY & 1u) == skippedLineParity) {
			continue;
		}
		auto* line = software.vram.data() + gxGpuSoftwareVramIndex(software, 0, static_cast<i32>(targetY));
		std::fill_n(line + x, first, colorWord);
		if (first != width) std::fill_n(line, width - first, colorWord);
	}
}

u32 executeCpuToVram(
	GxGpuSoftwareState& software,
	const GxGpuCommandStorage& commandBuffer,
	size_t commandIndex) {
	const u32 wordStart = commandBuffer.commandWordStart[commandIndex];
	const u32 xyWord = commandBuffer.words[wordStart + 1u];
	const u32 sizeWord = commandBuffer.words[wordStart + 2u];
	const u32 ext = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const u32 x = gxGpuTransferX(xyWord);
	const u32 y = gxGpuTransferY(xyWord, ext);
	const u32 width = gxGpuTransferWidth(sizeWord);
	const u32 height = gxGpuTransferHeight(sizeWord);
	const u32 emittedPixels = gxGpuTransferEmittedPixelCount(width, height, commandBuffer.commandWordCount[commandIndex]);
	const u32 e6 = commandBuffer.commandMaskBitModeWord[commandIndex];
	const u16 check = gxGpuMaskBitCheckBeforeDraw(e6) ? 0x8000u : 0u;
	const u16 mask = gxGpuMaskBitSetWhileDrawing(e6) ? 0x8000u : 0u;
	// Odd rows and masked destinations still consume consecutive halfwords.
	const u8* source = reinterpret_cast<const u8*>(commandBuffer.words.data() + wordStart + 3u);
	for (u32 row = 0, remaining = emittedPixels; remaining; ++row) {
		const u32 count = std::min(remaining, width);
		const u32 first = gxGpuVramWrappedWidth(x, count);
		auto* target = software.vram.data() + gxGpuSoftwareVramIndex(software, 0, gxGpuVramYAddress(y + row, ext));
		gxGpuSoftwareTransferRun(target + x, source, first, check, mask, false);
		if (first != count) gxGpuSoftwareTransferRun(target, source + first * sizeof(u16), count - first, check, mask, false);
		source += count * sizeof(u16);
		remaining -= count;
	}
	software.textureCache.update(software.vram.data(), x, y, width, height, ext);
	return emittedPixels;
}

void executeVramToVram(
	GxGpuSoftwareState& software,
	const GxGpuCommandStorage& commandBuffer,
	size_t commandIndex) {
	const u32 wordStart = commandBuffer.commandWordStart[commandIndex];
	const u32 sourceWord = commandBuffer.words[wordStart + 1u];
	const u32 targetWord = commandBuffer.words[wordStart + 2u];
	const u32 sizeWord = commandBuffer.words[wordStart + 3u];
	const u32 ext = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const u32 e6 = commandBuffer.commandMaskBitModeWord[commandIndex];
	const u32 sourceX = gxGpuTransferX(sourceWord);
	const u32 sourceY = gxGpuTransferY(sourceWord, ext);
	const u32 targetX = gxGpuTransferX(targetWord);
	const u32 targetY = gxGpuTransferY(targetWord, ext);
	const u32 width = gxGpuTransferWidth(sizeWord);
	const u32 height = gxGpuTransferHeight(sizeWord);

	const u16 check = gxGpuMaskBitCheckBeforeDraw(e6) ? 0x8000u : 0u;
	const u16 mask = gxGpuMaskBitSetWhileDrawing(e6) ? 0x8000u : 0u;
	constexpr u32 xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u;
	const u32 distanceX = (targetX - sourceX) & xMask;
	const bool sameRow = gxGpuSoftwareVramIndex(software, 0, sourceY) == gxGpuSoftwareVramIndex(software, 0, targetY);
	const u32 runWidth = gxGpuVramCopyRunWidth(width, distanceX, sameRow);
	// The next latch sees this one's writes. Split runs at either X edge,
	// walking the pieces from the same end as the lanes inside each one.
	const bool reverse = sameRow && distanceX != 0u && distanceX < runWidth;
	for (u32 y = 0; y < height; ++y) {
		const auto* source = software.vram.data() + gxGpuSoftwareVramIndex(software, 0, gxGpuVramYAddress(sourceY + y, ext));
		auto* target = software.vram.data() + gxGpuSoftwareVramIndex(software, 0, gxGpuVramYAddress(targetY + y, ext));
		for (u32 x = 0; x < width; x += runWidth) {
			const u32 count = std::min(runWidth, width - x);
			for (u32 remaining = count; remaining;) {
				const u32 edge = x + (reverse ? remaining - 1u : count - remaining);
				const u32 sx = (sourceX + edge) & xMask;
				const u32 tx = (targetX + edge) & xMask;
				const u32 span = reverse ? std::min(remaining, std::min(sx, tx) + 1u)
					: gxGpuVramWrappedWidth(std::max(sx, tx), remaining);
				const u32 back = reverse ? span - 1u : 0u;
				gxGpuSoftwareTransferRun(target + (tx - back), reinterpret_cast<const u8*>(source + (sx - back)),
					span, check, mask, reverse);
				remaining -= span;
			}
		}
	}
	software.textureCache.update(software.vram.data(), targetX, targetY, width, height, ext);
}

template<bool Profile>
size_t executeCommands(
	GxGpuSoftwareState& software,
	const GxGpuCommandStorage& commandBuffer,
	size_t processedCommandCount,
	size_t commandLimit,
	GxUploadProfileFrame* profile) {
	for (size_t commandIndex = processedCommandCount; commandIndex < commandLimit; commandIndex += 1u) {
		const u32 kind = commandBuffer.commandKind[commandIndex];
		if (kind != GX_GPU_COMMAND_DRAW_POLYGON && kind != GX_GPU_COMMAND_DRAW_RECTANGLE) software.blocks.flush(software);
		switch (kind) {
			case GX_GPU_COMMAND_DRAW_POLYGON:
				drawGxGpuSoftwarePolygon(software, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_DRAW_LINE:
			case GX_GPU_COMMAND_DRAW_POLYLINE:
				drawGxGpuSoftwareLine(software, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_DRAW_RECTANGLE: {
				const u32 start = commandBuffer.commandWordStart[commandIndex];
				const u32 xy = commandBuffer.words[start + 1u];
				const u32 offset = commandBuffer.commandDrawingOffsetWord[commandIndex];
				const i32 x = gxGpuRectangleX(xy, offset), y = gxGpuRectangleY(xy, offset);
				const u32 mode = commandBuffer.commandDrawModeWord[commandIndex], size = commandBuffer.commandRectangleSize[commandIndex];
				if (gxGpuCommandTextureEnabled(commandBuffer.commandOpcode[commandIndex]))
					drawGxGpuSoftwareSprite<true>(software, commandBuffer, commandIndex, x, y, size, commandBuffer.words[start + 2u], mode);
				else drawGxGpuSoftwareSprite<false>(software, commandBuffer, commandIndex, x, y, size, 0u, mode);
				break;
			}
			case GX_GPU_COMMAND_FILL_RECTANGLE:
				executeFillRectangle(software, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_COPY_VRAM_TO_VRAM:
				executeVramToVram(software, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM:
				if constexpr (Profile) {
					const auto start = std::chrono::steady_clock::now();
					const u32 pixels = executeCpuToVram(software, commandBuffer, commandIndex);
					const auto elapsed = std::chrono::duration_cast<std::chrono::nanoseconds>(
						std::chrono::steady_clock::now() - start).count();
					profile->recordCpuToVram(static_cast<u64>(pixels) * sizeof(u16), 0u, 0u, static_cast<u64>(elapsed));
				} else {
					executeCpuToVram(software, commandBuffer, commandIndex);
				}
				break;
		}
	}
	software.blocks.flush(software);
	return processedCommandCount < commandLimit ? commandLimit : processedCommandCount;
}

} // namespace

size_t executeGxGpuSoftwareCommands(
	GxGpuSoftwareState& software,
	const GxGpuCommandStorage& commandBuffer,
	size_t processedCommandCount,
	size_t commandLimit,
	GxUploadProfileFrame* profile) {
	if (profile != nullptr) {
		return executeCommands<true>(software, commandBuffer, processedCommandCount, commandLimit, profile);
	}
	return executeCommands<false>(software, commandBuffer, processedCommandCount, commandLimit, nullptr);
}

} // namespace bmsx
