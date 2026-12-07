#include "boot_rom_fixture.h"

#include "blua32_test_rom.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/opcode.h"
#include "spec/blua32/builtin.h"
#include "rompack/tooling/blua32_symbols.h"
#include "bytecode_writer.h"

#include <span>

namespace bmsx::test {
namespace {

Blua32TestImage makeMinimalImage() {
	Blua32TestImage image;
	image.text.resize(2 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::HALT, 0, 0);
	writeAJ(image.text, 1, Bc::JMP, 0, -2);
	image.functions.push_back(Blua32TestFunction{
		.firstWord = 0u,
		.wordCount = 2u,
	});
	return image;
}

} // namespace

std::vector<u8> makeMinimalBootRom(
	RomImageDomain domain) {
	CartManifest manifest;
	if (domain == RomImageDomain::Cartridge) {
		manifest.hardware.emplace_back(CartridgeRomDeviceConfig{});
	}
	return makeMinimalBootRom(domain, manifest);
}

std::vector<u8> makeMinimalBootRom(
	RomImageDomain domain,
	const CartManifest& manifest, u32 bssByteCount) {
	Blua32TestImage image = makeMinimalImage();
	if (domain == RomImageDomain::System) {
		for (const LuaBootPrimitive& primitive : LUA_BOOT_PRIMITIVES) {
			image.systemGlobalNames.emplace_back(primitive.name);
		}
	}
	return encodeBlua32TestRom(
		domain,
		image,
		manifest,
		bssByteCount
	).bytes;
}

std::vector<u8> makeMinimalDiagnosticBootRom(RomImageDomain domain) {
	Blua32TestImage image = makeMinimalImage();
	if (domain == RomImageDomain::System) {
		for (const LuaBootPrimitive& primitive : LUA_BOOT_PRIMITIVES) {
			image.systemGlobalNames.emplace_back(primitive.name);
		}
	}
	const Blua32TestRom executable = encodeBlua32TestRom(domain, image);
	Blua32SymbolsImage symbols;
	symbols.imageAddress = (domain == RomImageDomain::System ? SYSTEM_ROM_BASE : CART_ROM_BASE)
		+ BLUA32_TEST_IMAGE_OFFSET;
	symbols.functionAddresses = executable.functionAddresses;
	symbols.metadata.functionIds.emplace_back("test.boot");
	symbols.metadata.globalNames = image.globalNames;
	symbols.metadata.systemGlobalNames = image.systemGlobalNames;
	symbols.metadata.debugRanges.push_back(std::make_shared<const SourceRange>(SourceRange{
		"test/boot.lua",
		SourcePosition{3, 5},
		SourcePosition{3, 9},
	}));
	symbols.metadata.debugInlineCallSiteChains.push_back(std::make_shared<const std::vector<Blua32InlineCallSite>>());
	symbols.metadata.debugInlineCallSiteChainIds.push_back(0u);
	symbols.metadata.resumePointsByFunction.resize(image.functions.size());
	symbols.metadata.localSlotsByFunction.resize(image.functions.size());
	symbols.metadata.upvalueBindingsByFunction.resize(image.functions.size());
	image.toolingSymbols = encodeBlua32SymbolsImage(symbols);
	return encodeBlua32TestRom(domain, image).bytes;
}

std::vector<u8> makeMinimalDataRom(const CartManifest& manifest) {
	return encodeBlua32TestDataRom(manifest);
}

std::vector<u8> makeMinimalDataRom() {
	return encodeBlua32TestDataRom();
}

} // namespace bmsx::test
