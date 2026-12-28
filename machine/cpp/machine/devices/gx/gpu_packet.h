#pragma once

#include "common/primitives.h"
#include "spec/gx/gp0.h"

#include <array>

namespace bmsx {

constexpr u8 GX_GPU_COMMAND_DRAW_POLYGON = 1u;
constexpr u8 GX_GPU_COMMAND_DRAW_LINE = 2u;
constexpr u8 GX_GPU_COMMAND_DRAW_POLYLINE = 3u;
constexpr u8 GX_GPU_COMMAND_DRAW_RECTANGLE = 4u;
constexpr u8 GX_GPU_COMMAND_FILL_RECTANGLE = 5u;
constexpr u8 GX_GPU_COMMAND_COPY_VRAM_TO_VRAM = 6u;
constexpr u8 GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM = 7u;
constexpr u8 GX_GPU_COMMAND_READ_VRAM_TO_CPU = 8u;
constexpr u8 GX_GPU_SKIPPED_LINE_NONE = 2u;
constexpr u32 GX_GPU_DRAW_MODE_MASK = 0x00003fffu;
constexpr u32 GX_GPU_TEXTURE_WINDOW_MASK = 0x000fffffu;
constexpr u32 GX_GPU_DRAWING_AREA_MASK = 0x000fffffu;
constexpr u32 GX_GPU_DRAWING_OFFSET_MASK = 0x003fffffu;
constexpr u32 GX_GPU_MASK_BIT_MODE_MASK = 0x3u;

constexpr i32 GX_GPU_MAX_PRIMITIVE_WIDTH = 1024;
constexpr i32 GX_GPU_MAX_PRIMITIVE_HEIGHT = 512;

inline bool gxGpuSegmentExceedsPrimitiveSize(i32 x0, i32 y0, i32 x1, i32 y1) {
	const i32 left = x0 < x1 ? x0 : x1;
	const i32 right = x0 > x1 ? x0 : x1;
	const i32 top = y0 < y1 ? y0 : y1;
	const i32 bottom = y0 > y1 ? y0 : y1;
	return right - left >= GX_GPU_MAX_PRIMITIVE_WIDTH || bottom - top >= GX_GPU_MAX_PRIMITIVE_HEIGHT;
}

inline bool gxGpuTriangleExceedsPrimitiveSize(i32 x0, i32 y0, i32 x1, i32 y1, i32 x2, i32 y2) {
	const i32 min12x = x1 < x2 ? x1 : x2;
	const i32 max12x = x1 > x2 ? x1 : x2;
	const i32 min12y = y1 < y2 ? y1 : y2;
	const i32 max12y = y1 > y2 ? y1 : y2;
	const i32 left = x0 < min12x ? x0 : min12x;
	const i32 right = x0 > max12x ? x0 : max12x;
	const i32 top = y0 < min12y ? y0 : min12y;
	const i32 bottom = y0 > max12y ? y0 : max12y;
	return right - left >= GX_GPU_MAX_PRIMITIVE_WIDTH || bottom - top >= GX_GPU_MAX_PRIMITIVE_HEIGHT;
}

// Shared by the ingress decoder, execution latch and renderers. Only the
// rectangle size and image payload length depend on words after the opcode.
struct Gp0Command {
	u8 wordCount = 1u;
	u8 kind = 0u;
	u8 vertexCount = 0u;
	u8 positionStride = 1u;
	u8 colorStride = 0u;
	u8 texturePageWord = 0u;
	bool barrier = false;
	bool filtered = false;
};

inline constexpr auto GX_GPU_GP0_COMMANDS = [] {
	std::array<Gp0Command, 256> table{};
	table[0x00].filtered = true;
	for (u32 i = 0x04; i <= 0x1e; ++i) table[i].filtered = true;
	table[0xe0].filtered = true;
	for (u32 i = 0xe7; i <= 0xef; ++i) table[i].filtered = true;
	table[GX_GPU_GP0_IRQ_REQUEST].barrier = true;
	table[GX_GPU_GP0_FILL_RECTANGLE] = {3, GX_GPU_COMMAND_FILL_RECTANGLE};
	// Raw texture and semi-transparency bits do not affect packet layout.
	for (u32 op = GX_GPU_GP0_POLYGON_FIRST; op <= GX_GPU_GP0_RECTANGLE_LAST; op += 4u) {
		const u8 textured = (op & GX_GPU_GP0_RENDER_TEXTURE_BIT) != 0u;
		const u8 shaded = (op & GX_GPU_GP0_RENDER_GOURAUD_BIT) != 0u;
		const bool extra = (op & GX_GPU_GP0_RENDER_QUAD_OR_POLYLINE_BIT) != 0u;
		Gp0Command command;
		if (op <= GX_GPU_GP0_POLYGON_LAST) {
			command.kind = GX_GPU_COMMAND_DRAW_POLYGON;
			command.vertexCount = extra ? 4 : 3;
			command.positionStride = 1 + textured + shaded;
			command.colorStride = shaded ? command.positionStride : 0;
			command.wordCount = command.vertexCount * command.positionStride + (shaded ^ 1);
			if (textured) command.texturePageWord = static_cast<u8>(gxGpuPolygonTexturePageWordIndex(op));
		} else if (op <= GX_GPU_GP0_LINE_LAST) {
			// A polyline starts with two vertices. Each following vertex
			// completes a new two-vertex line, with the original opcode.
			command.kind = extra ? GX_GPU_COMMAND_DRAW_POLYLINE : GX_GPU_COMMAND_DRAW_LINE;
			command.vertexCount = 2;
			command.positionStride = 1 + shaded;
			command.colorStride = shaded ? command.positionStride : 0;
			command.wordCount = 3 + shaded;
		} else {
			command.kind = GX_GPU_COMMAND_DRAW_RECTANGLE;
			command.vertexCount = 1;
			command.wordCount = 2 + textured + ((op & GX_GPU_GP0_RECTANGLE_SIZE_MASK) == 0u);
		}
		for (u32 i = op; i < op + 4u; ++i) table[i] = command;
	}
	for (u32 i = GX_GPU_GP0_VRAM_TO_VRAM_FIRST; i <= GX_GPU_GP0_VRAM_TO_VRAM_LAST; ++i)
		table[i] = {4, GX_GPU_COMMAND_COPY_VRAM_TO_VRAM};
	for (u32 i = GX_GPU_GP0_CPU_TO_VRAM_FIRST; i <= GX_GPU_GP0_CPU_TO_VRAM_LAST; ++i)
		table[i] = {3, GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM};
	for (u32 i = GX_GPU_GP0_VRAM_TO_CPU_FIRST; i <= GX_GPU_GP0_VRAM_TO_CPU_LAST; ++i) {
		table[i] = {3, GX_GPU_COMMAND_READ_VRAM_TO_CPU};
		table[i].barrier = true;
	}
	return table;
}();

struct GxGpuDrawState {
	u32 drawModeWord = 0u;
	u32 vramYAddressExtensionWord = 0u;
	u32 textureWindowWord = 0u;
	u32 drawingAreaTopLeftWord = 0u;
	u32 drawingAreaBottomRightWord = 0u;
	u32 drawingOffsetWord = 0u;
	u32 maskBitModeWord = 0u;
	// Effective skipped field at admission, or GX_GPU_SKIPPED_LINE_NONE.
	u8 skippedLineParity = GX_GPU_SKIPPED_LINE_NONE;
};

struct GxGpuPacket {
	std::array<u32, GX_GPU_GP0_COMMAND_BUFFER_WORDS> words{};
	u8 kind = 0u;
	u8 opcode = 0u;
	u32 wordCount = 0u;
	u32 rectangleSize = 0u;
	GxGpuDrawState drawState;
};

} // namespace bmsx
