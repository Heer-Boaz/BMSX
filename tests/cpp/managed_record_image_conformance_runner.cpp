#include "common/endian.h"
#include "rompack/blua32_type_relocation.h"
#include "rompack/tooling/blua32_image.h"
#include "spec/bmsx/memory_map.h"

#include <fstream>
#include <iostream>
#include <iterator>

namespace {
std::vector<bmsx::u8> read(const char* path) {
	std::ifstream input(path, std::ios::binary);
	if (!input) throw std::runtime_error("Image fixture is not readable.");
	return {std::istreambuf_iterator<char>(input), std::istreambuf_iterator<char>()};
}
void write(const std::string& path, std::span<const bmsx::u8> bytes) {
	std::ofstream output(path, std::ios::binary);
	output.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
	if (!output) throw std::runtime_error("Image evidence could not be written.");
}
std::vector<bmsx::u8> describe(const bmsx::Blua32ImageLayout& image, std::span<const bmsx::Blua32RecordTypeImport> imports) {
	using namespace bmsx;
	const auto records = bindBlua32ImageTypes(image, imports);
	std::vector<u8> bytes;
	const auto word = [&](u32 value) { const size_t offset = bytes.size(); bytes.resize(offset + 4); writeLE32(bytes.data() + offset, value); };
	word(image.header.typeDirectoryAddress); word(image.header.contractManifestAddress); word(static_cast<u32>(records.size()));
	for (size_t index = 0; index < records.size(); ++index) {
		const auto& record = records[index]; const auto& physical = image.types[index];
		word(record.address); word(static_cast<u32>(record.type.name.size()));
		bytes.insert(bytes.end(), record.type.name.begin(), record.type.name.end());
		word(static_cast<u32>(record.contractBytes.size())); bytes.insert(bytes.end(), record.contractBytes.begin(), record.contractBytes.end());
		word(physical.nameAddress); word(physical.fieldTableAddress); word(physical.edgeTableAddress); word(static_cast<u32>(physical.fields.size()));
		for (const auto& field : physical.fields) { word(field.nameAddress); word(field.typeRefAddress); word(field.offset); word(field.kind); word(field.detail); }
		if (physical.descriptorKind == 2) { word(physical.elementTypeRefAddress); word(physical.elementType->kind); word(physical.elementType->detail); }
	}
	word(static_cast<u32>(image.constants.size()));
	for (const auto& constant : image.constants) word(std::get<Blua32TypeDescriptorConstant>(constant).address);
	return bytes;
}
} // namespace

int main(int argc, char** argv) {
	if (argc != 4) return 2;
	try {
		using namespace bmsx;
		const auto systemBytes = read(argv[1]), cartBytes = read(argv[2]);
		const auto system = decodeBlua32Image(systemBytes, 4096);
		const auto imports = bindBlua32ImageTypes(system, {});
		write(std::string(argv[3]) + ".system", describe(system, {}));
		for (ExecutionDomainId slot : {0, 1}) {
			const auto mounted = relocateBlua32ImageTypeReferences(cartBytes, CART_ROM_BASE + 4096, slot);
			const auto cart = decodeBlua32Image(mounted.bytes, CART_ROM_BASE + 4096);
			write(std::string(argv[3]) + ".slot" + std::to_string(slot), describe(cart, imports));
			write(std::string(argv[3]) + ".mounted" + std::to_string(slot), mounted.bytes);
			assertRetainedBlua32Types(cart, decodeBlua32Image(mounted.bytes, CART_ROM_BASE + 4096));
		}
		return 0;
	} catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
