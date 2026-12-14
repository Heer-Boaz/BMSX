#include "boot_rom_fixture.h"

#include "blua32_test_rom.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/opcode.h"
#include "spec/blua32/builtin.h"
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

std::vector<u8> makeMinimalDataRom(const CartManifest& manifest) {
	return encodeBlua32TestDataRom(manifest);
}

std::vector<u8> makeMinimalDataRom() {
	return encodeBlua32TestDataRom();
}

} // namespace bmsx::test
