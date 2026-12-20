#pragma once

#include "rompack/tooling/blua32_image.h"
#include "spec/blua32/execution_domain.h"
#include "rompack/tooling/blua32_symbols.h"

#include <optional>
#include <string_view>

namespace bmsx {

struct RomImage;

struct Blua32SourcePosition {
	std::string_view path;
	u32 line;
	u32 column;
};

auto blua32DiagnosticPosition(const RomImage& rom, u32 pc) -> std::optional<Blua32SourcePosition>;

struct Blua32ToolingImage {
	Blua32ImageLayout layout;
	std::optional<Blua32SymbolsImage> symbols;
};

struct Blua32ToolingMedia {
	std::optional<Blua32ToolingImage> system;
	std::optional<Blua32ToolingImage> cartridge;
};

auto loadBlua32ToolingImage(
	const RomImage& rom,
	u32 romBaseAddress,
	std::optional<Blua32SymbolsImage> symbols,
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
