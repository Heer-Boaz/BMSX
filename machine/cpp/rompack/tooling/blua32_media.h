#pragma once

#include "rompack/tooling/toc.h"
#include "rompack/tooling/blua32_image.h"
#include "spec/blua32/execution_domain.h"
#include "rompack/tooling/blua32_symbols.h"

#include <optional>
#include <span>
#include <string_view>

namespace bmsx {

struct RomImage;

struct Blua32ToolingImage {
	Blua32ImageLayout layout;
	std::optional<Blua32SymbolsImage> symbols;
};

struct Blua32ToolingMedia {
	std::optional<Blua32ToolingImage> system;
	std::optional<Blua32ToolingImage> cartridge;
};

// Omitted entries decode the ROM TOC; supplied entries (including empty) are
// authoritative. A cart decodes against its BIOS image, `base`.
auto loadBlua32ToolingImage(
	const RomImage& rom,
	u32 romBaseAddress,
	std::optional<std::span<const RomTocEntry>> tocEntries = std::nullopt,
	const Blua32ImageLayout* base = nullptr
) -> std::optional<Blua32ToolingImage>;

auto blua32ToolingImageForDomain(
	const Blua32ToolingMedia& media,
	ExecutionDomainId executionDomainId
) -> const Blua32ToolingImage*;

auto blua32StartupSourcePath(
	const Blua32ToolingImage* image,
	u32 startupFunctionAddress
) -> std::optional<std::string_view>;

} // namespace bmsx
