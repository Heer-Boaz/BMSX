#include "rompack/tooling/blua32_media.h"

#include "common/endian.h"
#include "common/serializer/binary_stream.h"
#include "spec/blua32/diagnostics.h"
#include "spec/rompack/image.h"

#include <utility>

namespace bmsx {

auto blua32DiagnosticPosition(const RomImage& rom, u32 pc) -> std::optional<Blua32SourcePosition> {
	const u32 offset = rom.header.blua32DiagnosticDirectoryOffset;
	if (offset == 0) return std::nullopt;
	const u8* directory = rom.bytes.data() + offset;
	const u8* files = directory + readLE32(directory + BLUA32_DIAGNOSTIC_DIRECTORY_FILE_TABLE_OFFSET);
	u32 first = 0, last = readLE32(directory + BLUA32_DIAGNOSTIC_DIRECTORY_BLOCK_COUNT_OFFSET);
	const u8* blocks = directory + BLUA32_DIAGNOSTIC_DIRECTORY_HEADER_SIZE;
	if (pc >= readLE32(blocks + last * BLUA32_DIAGNOSTIC_BLOCK_RECORD_SIZE)) return std::nullopt;
	while (first < last) {
		const u32 mid = (first + last) >> 1;
		if (readLE32(blocks + mid * BLUA32_DIAGNOSTIC_BLOCK_RECORD_SIZE) <= pc) first = mid + 1;
		else last = mid;
	}
	if (first == 0) return std::nullopt;
	const u8* block = blocks + (first - 1) * BLUA32_DIAGNOSTIC_BLOCK_RECORD_SIZE;
	u32 current = readLE32(block + BLUA32_DIAGNOSTIC_BLOCK_PC_START_OFFSET) - 4;
	const u8* start = directory + readLE32(block + BLUA32_DIAGNOSTIC_BLOCK_STREAM_OFFSET);
	const u8* end = directory + readLE32(block + BLUA32_DIAGNOSTIC_BLOCK_RECORD_SIZE + BLUA32_DIAGNOSTIC_BLOCK_STREAM_OFFSET);
	BinaryReader rows({start + readLE16(start), end});
	u32 index = 0, line = 0, column = 0;
	bool gap = false;
	while (current < pc) {
		const u32 tag = rows.u8();
		if (tag < 128) {
			current += ((tag & 3) + 1) * 4;
			if (current > pc) break;
			column += (tag >> 2) - 16;
			gap = false;
		} else {
			if (tag == 255) break;
			u32 skip = (tag >> 4) & 7;
			if (skip == 7) skip += rows.varu32();
			current += (skip + 1) * 4;
			if (current > pc) break;
			if (tag & BLUA32_DIAGNOSTIC_STACK) rows.varu32();
			if (tag & BLUA32_DIAGNOSTIC_FILE) index += rows.vari32();
			if (tag & BLUA32_DIAGNOSTIC_LINE) line += rows.vari32();
			gap = (tag & BLUA32_DIAGNOSTIC_GAP) != 0;
			if (!gap) column += rows.vari32();
		}
	}
	if (gap) return std::nullopt;
	const u8* file = files + index * BLUA32_DIAGNOSTIC_FILE_RECORD_SIZE;
	const auto* path = reinterpret_cast<const char*>(directory + readLE32(file + BLUA32_DIAGNOSTIC_FILE_PATH_OFFSET));
	return Blua32SourcePosition{
		std::string_view(path, readLE32(file + BLUA32_DIAGNOSTIC_FILE_PATH_BYTE_COUNT_OFFSET)),
		line, column
	};
}

auto loadBlua32ToolingImage(
	const RomImage& rom,
	u32 romBaseAddress,
	std::optional<Blua32SymbolsImage> symbols,
	const Blua32ImageLayout* base
) -> std::optional<Blua32ToolingImage> {
	std::optional<Blua32ImageLayout> layout =
		decodeBlua32RomImage(rom.bytes, romBaseAddress, base);
	if (!layout) {
		return std::nullopt;
	}
	return Blua32ToolingImage{
		std::move(*layout),
		std::move(symbols),
	};
}

auto blua32ToolingImageForDomain(
	const Blua32ToolingMedia& media,
	ExecutionDomainId executionDomainId
) -> const Blua32ToolingImage* {
	const auto& image = executionDomainId == SYSTEM_EXECUTION_DOMAIN_ID ? media.system : media.cartridge;
	return image ? &*image : nullptr;
}

auto blua32StartupSourcePath(
	const Blua32ToolingImage* image,
	u32 startupFunctionAddress
) -> std::optional<std::string_view> {
	if (image == nullptr || !image->symbols) return std::nullopt;
	const auto& fn = image->layout.functions[static_cast<size_t>(blua32FunctionIndexAtAddress(image->layout, startupFunctionAddress))];
	return blua32SourceRangeAtPc(*image->symbols, image->layout.header.textAddress, fn.address)->path;
}

} // namespace bmsx
