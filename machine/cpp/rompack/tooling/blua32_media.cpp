#include "rompack/tooling/blua32_media.h"

#include "rompack/image.h"
#include "rompack/toc.h"

#include <utility>

namespace bmsx {

auto loadBlua32ToolingImage(
	const RomImage& rom,
	u32 romBaseAddress,
	ExecutionDomainId domain,
	std::optional<std::span<const RomTocEntry>> tocEntries
) -> std::optional<Blua32ToolingImage> {
	std::optional<Blua32ImageLayout> layout =
		decodeBlua32RomImage(rom.bytes, romBaseAddress, domain);
	if (!layout) {
		return std::nullopt;
	}
	std::optional<Blua32SymbolsImage> symbols;
	RomTocPayload decodedToc;
	if (!tocEntries) {
		decodedToc = decodeRomToc(rom.bytes.subspan(
			rom.header.tocOffset,
			rom.header.tocLength
		));
		tocEntries = std::span<const RomTocEntry>(decodedToc.entries);
	}
	for (const RomTocEntry& entry : *tocEntries) {
		if (entry.resid == BLUA32_SYMBOLS_IMAGE_ID) {
			const size_t start = static_cast<size_t>(*entry.start);
			const size_t byteCount = static_cast<size_t>(
				*entry.end - *entry.start
			);
			symbols.emplace(
				decodeBlua32SymbolsImage(rom.bytes.subspan(start, byteCount))
			);
			break;
		}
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
	if (executionDomainId < 0) {
		return media.system ? &*media.system : nullptr;
	}
	const std::optional<Blua32ToolingImage>& image =
		media.cartridgeSlots[static_cast<size_t>(executionDomainId)];
	return image ? &*image : nullptr;
}

auto blua32StartupSourcePath(
	const Blua32ToolingImage* image,
	u32 startupFunctionAddress
) -> std::optional<std::string_view> {
	if (image == nullptr || !image->symbols) return std::nullopt;
	const auto& fn = image->layout.functions[blua32FunctionIndexAtAddress(image->layout, startupFunctionAddress)];
	return blua32SourceRangeAtPc(*image->symbols, image->layout.header.textAddress, fn.codeAddress)->path;
}

} // namespace bmsx
