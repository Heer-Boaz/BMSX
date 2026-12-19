#include "rompack/tooling/blua32_media.h"

#include "spec/rompack/image.h"

#include <utility>

namespace bmsx {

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
