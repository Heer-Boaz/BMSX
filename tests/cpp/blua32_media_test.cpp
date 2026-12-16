#include "rompack/image.h"
#include "rompack/tooling/blua32_media.h"
#include "rompack/tooling/blua32_symbols.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/opcode.h"
#include "support/blua32_test_rom.h"
#include "support/bytecode_writer.h"

#include <algorithm>
#include <iostream>
#include <memory>
#include <stdexcept>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

test::Blua32TestImage makeImage(RomImageDomain domain, bool includeSymbols) {
	test::Blua32TestImage source;
	source.text.resize(INSTRUCTION_BYTES);
	writeAD(source.text, 0, Bc::RET, 0, 2);
	source.functions = {{.firstWord = 0, .wordCount = 1}};
	if (!includeSymbols) return source;

	const u32 base = domain == RomImageDomain::System ? SYSTEM_ROM_BASE : CART_ROM_BASE;
	const u32 functionAddress = test::encodeBlua32TestRom(domain, source).functionAddresses[0];
	const auto range = std::make_shared<const SourceRange>(SourceRange{"fixture/entry.lua", {1, 1}, {1, 7}});
	const auto noInlineCalls = std::make_shared<const std::vector<Blua32InlineCallSite>>();
	Blua32SymbolsImage symbols;
	symbols.imageAddress = base + test::BLUA32_TEST_IMAGE_OFFSET;
	symbols.functionAddresses = {functionAddress};
	symbols.moduleFunctions = {{"fixture/entry.lua", functionAddress}};
	auto& metadata = symbols.metadata;
	metadata.functionIds = {"fixture.entry"};
	metadata.functionDisplayNames = {"entry"};
	metadata.functionDefinitions = {range};
	metadata.debugRanges = {range};
	metadata.debugInlineCallSiteChains = {noInlineCalls};
	metadata.debugInlineCallSiteChainIds = {0};
	metadata.statementPointsByFunction = {{{0, range, noInlineCalls}}};
	metadata.localSlotsByFunction.resize(source.functions.size());
	metadata.upvalueBindingsByFunction.resize(source.functions.size());
	source.toolingSymbols = encodeBlua32SymbolsImage(symbols);
	return source;
}

void testExternalSymbolsForBothDomains() {
	for (RomImageDomain domain : {RomImageDomain::System, RomImageDomain::Cartridge}) {
		const u32 base = domain == RomImageDomain::System ? SYSTEM_ROM_BASE : CART_ROM_BASE;
		for (bool includeSymbols : {false, true}) {
			const auto source = makeImage(domain, includeSymbols);
			const auto rom = test::encodeBlua32TestRom(domain, source);
			RomImage image;
			if (domain == RomImageDomain::System) image = parseSystemRomImage(rom.bytes.data(), rom.bytes.size());
			else {
				const auto package = parseCartridgePackage(rom.bytes.data(), rom.bytes.size());
				image = {package.bytes, package.header};
			}
			const auto bare = loadBlua32ToolingImage(image, base, std::nullopt);
			std::optional<Blua32SymbolsImage> symbols;
			if (includeSymbols) symbols.emplace(decodeBlua32SymbolsImage(source.toolingSymbols));
			const auto decoded = loadBlua32ToolingImage(image, base, std::move(symbols));
			require(bare && decoded && !bare->symbols && decoded->symbols.has_value() == includeSymbols,
				"only external symbols are visible");
			for (const auto* loaded : {&*decoded, &*bare}) {
				const auto& layout = loaded->layout;
				require(layout.address == base + image.header.blua32ImageOffset && layout.bytes.size() == image.header.blua32ImageByteCount,
					"tooling layout uses the admitted domain base and executable range");
				require(layout.bytes.data() == image.bytes.data() + image.header.blua32ImageOffset,
					"tooling executable bytes borrow the ROM rather than the directory or a copied buffer");
				require(layout.functions.size() == source.functions.size() && layout.functions[0].address == rom.functionAddresses[0]
					&& layout.header.textAddress == rom.textAddress
					&& std::equal(source.text.begin(), source.text.end(), layout.bytes.data() + (rom.bodyPc(0) - layout.address)),
					"directory selection never changes decoded functions or instruction bytes");
			}
			if (includeSymbols) {
				require(encodeBlua32SymbolsImage(*decoded->symbols) == source.toolingSymbols,
					"the external symbol graph survives decoding");
			}
		}
	}
}

void testDataOnlyRomHasNoToolingImage() {
	const auto rom = test::encodeBlua32TestDataRom();
	const auto package = parseCartridgePackage(rom.data(), rom.size());
	const RomImage image{package.bytes, package.header};
	for (u32 base : {SYSTEM_ROM_BASE, CART_ROM_BASE}) {
		require(!loadBlua32ToolingImage(image, base, std::nullopt), "data-only ROM has no executable tooling image");
	}
}
} // namespace

int main() {
	testExternalSymbolsForBothDomains();
	testDataOnlyRomHasNoToolingImage();
	std::cout << "BLUA32-MEDIA:PASS\n";
}
