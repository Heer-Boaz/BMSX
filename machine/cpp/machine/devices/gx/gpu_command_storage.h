#pragma once

#include "common/primitives.h"
#include "machine/devices/gx/gpu_packet.h"
#include "spec/gx/vram.h"
#include "spec/gx/gp0.h"

#include <array>
#include <cstddef>

namespace bmsx {

constexpr size_t GX_GPU_COMMAND_CAPACITY = 4096u;
constexpr size_t GX_GPU_COMMAND_WORD_CAPACITY = 0x80000u;
// An image load reaches VRAM in parts of whole lines. Each part is an upload
// command with its own header; until the next part the load holds a header and
// fewer than two lines.
constexpr size_t GX_GPU_IMAGE_LOAD_MAX_COMMAND_COUNT = GX_GPU_TRANSFER_MAX_HEIGHT;
constexpr size_t GX_GPU_IMAGE_LOAD_MAX_WORD_COUNT = 3u * GX_GPU_TRANSFER_MAX_HEIGHT + (GX_GPU_TRANSFER_MAX_PIXEL_COUNT >> 1u);
constexpr size_t GX_GPU_IMAGE_LOAD_HELD_WORD_COUNT = 3u + GX_GPU_TRANSFER_MAX_WIDTH;
// Below both thresholds a whole image load fits.
constexpr size_t GX_GPU_COMMAND_DRAIN_THRESHOLD = GX_GPU_COMMAND_CAPACITY - GX_GPU_IMAGE_LOAD_MAX_COMMAND_COUNT;
constexpr size_t GX_GPU_COMMAND_WORD_DRAIN_THRESHOLD = GX_GPU_COMMAND_WORD_CAPACITY - GX_GPU_IMAGE_LOAD_MAX_WORD_COUNT;

// Append-only GP0 arena. Command and word counts describe the live suffix.
// Publication hands out immutable intervals; the producer can append after
// them but cannot reuse those slots until the renderer releases the arena.
struct GxGpuCommandStorage {
	u32 serial = 0u;
	size_t commandHead = 0u;
	size_t commandCount = 0u;
	size_t presentCommandCount = 0u;
	size_t wordHead = 0u;
	size_t wordCount = 0u;
	std::array<u8, GX_GPU_COMMAND_CAPACITY> commandKind{};
	std::array<u8, GX_GPU_COMMAND_CAPACITY> commandOpcode{};
	std::array<u32, GX_GPU_COMMAND_CAPACITY> commandWordStart{};
	std::array<u32, GX_GPU_COMMAND_CAPACITY> commandWordCount{};
	std::array<u32, GX_GPU_COMMAND_CAPACITY> commandDrawModeWord{};
	std::array<u32, GX_GPU_COMMAND_CAPACITY> commandVramYAddressExtensionWord{};
	std::array<u32, GX_GPU_COMMAND_CAPACITY> commandTextureWindowWord{};
	std::array<u32, GX_GPU_COMMAND_CAPACITY> commandDrawingAreaTopLeftWord{};
	std::array<u32, GX_GPU_COMMAND_CAPACITY> commandDrawingAreaBottomRightWord{};
	std::array<u32, GX_GPU_COMMAND_CAPACITY> commandDrawingOffsetWord{};
	std::array<u32, GX_GPU_COMMAND_CAPACITY> commandMaskBitModeWord{};
	std::array<u8, GX_GPU_COMMAND_CAPACITY> commandSkippedLineParity{};
	std::array<u32, GX_GPU_COMMAND_CAPACITY> commandRectangleSize{};
	std::array<u32, GX_GPU_COMMAND_WORD_CAPACITY> words{};

	size_t commandEnd() const { return commandHead + commandCount; }
	size_t wordEnd() const { return wordHead + wordCount; }
};

} // namespace bmsx
