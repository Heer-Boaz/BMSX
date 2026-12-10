#include "blua32_test_rom.h"
#include "spec/blua32/bytecode.h"

#include "common/endian.h"
#include "common/hash_fnv.h"
#include "common/serializer/binencoder.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/opcode.h"
#include "spec/bmsx/memory_map.h"
#include "rompack/toc.h"
#include "rompack/tokens.h"
#include "rompack/tooling/blua32_symbols.h"
#include "rompack/tooling/toc_encode.h"

#include <algorithm>
#include <bit>
#include <cstring>
#include <span>
#include <type_traits>
#include <unordered_map>

namespace bmsx::test {
namespace {

auto alignOffset(u32 offset, u32 address, u32 alignment) -> u32 {
	const u32 value = address + offset;
	return ((value + alignment - 1u) & ~(alignment - 1u)) - address;
}

auto encodeManifest(const CartManifest& source) -> std::vector<u8> {
	BinObject manifest;
	if (source.title.has_value()) {
		manifest.emplace("title", *source.title);
	}
	BinArray hardware;
	hardware.reserve(source.hardware.size());
	for (const CartridgeDeviceConfig& config : source.hardware) {
		BinObject device;
		std::visit([&device](const auto& concrete) {
			using Config = std::remove_cvref_t<decltype(concrete)>;
			if constexpr (std::is_same_v<Config, CartridgeRomDeviceConfig>) {
				device.emplace("type", "rom");
			} else if constexpr (std::is_same_v<Config, CartridgeRamDeviceConfig>) {
				device.emplace("type", "ram");
				device.emplace("bytes", static_cast<i64>(concrete.bytes));
			} else {
				static_assert(std::is_same_v<Config, CartridgeMailboxDeviceConfig>);
				device.emplace("type", "mailbox");
			}
		}, config);
		hardware.emplace_back(std::move(device));
	}
	manifest.emplace("hardware", BinValue(std::move(hardware)));
	return encodeBinary(BinValue(std::move(manifest)));
}

auto encodeImage(
	RomImageDomain domain,
	const Blua32TestImage& source,
	std::vector<u32>& functionAddresses, u32 bssByteCount
) -> std::vector<u8> {
	const u32 imageAddress = (domain == RomImageDomain::System ? SYSTEM_ROM_BASE : CART_ROM_BASE) + BLUA32_TEST_IMAGE_OFFSET;

	const u32 functionTableOffset = blua32TestFunctionAddress(domain, 0) - imageAddress;
	u32 offset = functionTableOffset
		+ static_cast<u32>(source.functions.size()) * BLUA32_FUNCTION_RECORD_SIZE;
	const u32 upvalueTableOffset = alignOffset(offset, imageAddress, BLUA32_UPVALUE_RECORD_SIZE);
	u32 upvalueCount = 0;
	for (const Blua32TestFunction& function : source.functions) {
		upvalueCount += static_cast<u32>(function.upvalues.size());
	}
	offset = upvalueTableOffset + upvalueCount * BLUA32_UPVALUE_RECORD_SIZE;
	// Like the TypeScript fixture link, each record owns its K table. The
	// source pool supplies defaults, while a closure adds to its own table.
	std::vector<Blua32EncodedConstant> constants;
	std::vector<std::pair<u32, u32>> constantRanges;
	constantRanges.reserve(source.functions.size());
	std::vector<u8> text = source.text;
	std::span<u8> textBytes(text);
	for (const auto& function : source.functions) {
		const u32 base = static_cast<u32>(constants.size());
		const auto& values = function.constants ? *function.constants : source.constants;
		constants.insert(constants.end(), values.begin(), values.end());
		for (const auto& relocation : source.closureRelocations) {
			if (relocation.wordIndex - function.firstWord >= function.wordCount) continue;
			const u32 word = readInstructionWord(textBytes, relocation.wordIndex);
			writeInstructionWord(textBytes, relocation.wordIndex,
				instructionAD(static_cast<u8>(Bc::CLOSURE), instructionA(word), static_cast<u32>(constants.size()) - base));
			constants.emplace_back(static_cast<i32>(relocation.functionAddress));
		}
		constantRanges.emplace_back(base, static_cast<u32>(constants.size()) - base);
	}
	const u32 constantTableOffset = alignOffset(offset, imageAddress, 4u);
	offset = constantTableOffset
		+ static_cast<u32>(constants.size()) * BLUA32_CONSTANT_RECORD_SIZE;
	const u32 tableTemplateOffset = alignOffset(offset, imageAddress, 4u);
	offset = tableTemplateOffset;
	for (const auto& tableTemplate : source.tableTemplates)
		offset += static_cast<u32>(blua32TableTemplateBytes(tableTemplate.array.size(), tableTemplate.entries.size()));
	const u32 globalNameTableOffset = alignOffset(offset, imageAddress, 4u);
	offset = globalNameTableOffset
		+ static_cast<u32>(source.globalNames.size()) * BLUA32_GLOBAL_NAME_RECORD_SIZE;
	const u32 systemGlobalNameTableOffset = alignOffset(offset, imageAddress, 4u);
	offset = systemGlobalNameTableOffset
		+ static_cast<u32>(source.systemGlobalNames.size()) * BLUA32_GLOBAL_NAME_RECORD_SIZE;

	// A record's place: an address for a machine string, else an offset in the string area.
	std::unordered_map<std::string_view, u32> stringOffsetByValue;
	std::unordered_map<std::string_view, u32> machineStringAddressByValue;
	std::vector<std::string_view> strings;
	u32 stringRecordBytes = 0;
	if (domain == RomImageDomain::System) {
		for (size_t name = 0; name < MACHINE_STRING_COUNT; ++name) {
			machineStringAddressByValue.emplace(MACHINE_STRING_TEXTS[name], MACHINE_STRING_ADDRESSES[name]);
			strings.push_back(MACHINE_STRING_TEXTS[name]);
		}
	}
	const auto internString = [&](std::string_view value) {
		if (machineStringAddressByValue.contains(value) || !stringOffsetByValue.try_emplace(value, stringRecordBytes).second) return;
		strings.push_back(value);
		stringRecordBytes = alignOffset(stringRecordBytes + BLUA32_STRING_RECORD_HEADER_SIZE
			+ static_cast<u32>(value.size()), 0u, BLUA32_STRING_RECORD_ALIGNMENT);
	};
	const auto internConstant = [&](const Blua32EncodedConstant& constant) {
		if (const auto* value = std::get_if<std::string>(&constant)) internString(*value);
	};
	for (const Blua32EncodedConstant& constant : constants) internConstant(constant);
	for (const auto& tableTemplate : source.tableTemplates) {
		for (const auto& value : tableTemplate.array) internConstant(value);
		for (const auto& [key, value] : tableTemplate.entries) { internConstant(key); internConstant(value); }
	}
	for (const std::string& name : source.globalNames) {
		internString(name);
	}
	for (const std::string& name : source.systemGlobalNames) {
		internString(name);
	}

	const u32 stringBucketOffset = alignOffset(offset, imageAddress, 4u);
	const u32 stringBucketCount = std::bit_ceil(static_cast<u32>(strings.size()));
	const u32 stringRecordOffset = alignOffset(stringBucketOffset + 4u * stringBucketCount,
		imageAddress, BLUA32_STRING_RECORD_ALIGNMENT);
	offset = stringRecordOffset + stringRecordBytes;
	const u32 textOffset = alignOffset(offset, imageAddress, source.textAlignment);
	const u32 imageByteCount = textOffset + static_cast<u32>(source.text.size());
	const u32 functionTableAddress = imageAddress + functionTableOffset;
	const u32 stringAddress = imageAddress + stringRecordOffset;
	const auto stringRecordAddress = [&](std::string_view value) -> u32 {
		const auto machine = machineStringAddressByValue.find(value);
		return machine != machineStringAddressByValue.end() ? machine->second : stringAddress + stringOffsetByValue.at(value);
	};
	const u32 textAddress = imageAddress + textOffset;

	functionAddresses.resize(source.functions.size());
	for (u32 index = 0; index < functionAddresses.size(); ++index) {
		functionAddresses[index] = functionTableAddress + index * BLUA32_FUNCTION_RECORD_SIZE;
	}

	std::vector<u8> bytes(imageByteCount);
	writeLE32(bytes.data() + BLUA32_IMAGE_MAGIC_OFFSET, BLUA32_IMAGE_MAGIC);
	writeLE32(bytes.data() + BLUA32_IMAGE_BYTE_COUNT_OFFSET, imageByteCount);
	writeLE32(
		bytes.data() + BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET,
		functionTableAddress
	);
	writeLE32(
		bytes.data() + BLUA32_IMAGE_FUNCTION_COUNT_OFFSET,
		static_cast<u32>(source.functions.size())
	);
	writeLE32(
		bytes.data() + BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET,
		imageAddress + constantTableOffset
	);
	writeLE32(
		bytes.data() + BLUA32_IMAGE_CONSTANT_COUNT_OFFSET,
		static_cast<u32>(constants.size())
	);
	writeLE32(
		bytes.data() + BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET,
		imageAddress + globalNameTableOffset
	);
	writeLE32(
		bytes.data() + BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET,
		static_cast<u32>(source.globalNames.size())
	);
	writeLE32(
		bytes.data() + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET,
		imageAddress + systemGlobalNameTableOffset
	);
	writeLE32(
		bytes.data() + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET,
		static_cast<u32>(source.systemGlobalNames.size())
	);
	writeLE32(bytes.data() + BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET, imageAddress + tableTemplateOffset);
	writeLE32(bytes.data() + BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET, static_cast<u32>(source.tableTemplates.size()));
	writeLE32(bytes.data() + BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET, imageAddress + stringBucketOffset);
	writeLE32(bytes.data() + BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET, stringBucketCount);
	writeLE32(bytes.data() + BLUA32_IMAGE_RODATA_ADDRESS_OFFSET, textAddress);
	writeLE32(bytes.data() + BLUA32_IMAGE_RODATA_BYTE_COUNT_OFFSET, 0u);
	writeLE32(bytes.data() + BLUA32_IMAGE_DATA_LOAD_ADDRESS_OFFSET, textAddress);
	writeLE32(bytes.data() + BLUA32_IMAGE_DATA_BYTE_COUNT_OFFSET, 0u);
	writeLE32(
		bytes.data() + BLUA32_IMAGE_DATA_ADDRESS_OFFSET,
		RAM_BASE + MIN_RAM_SIZE
	);
	writeLE32(
		bytes.data() + BLUA32_IMAGE_BSS_ADDRESS_OFFSET,
		DYNAMIC_RAM_BASE
	);
	writeLE32(bytes.data() + BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET, bssByteCount);
	writeLE32(bytes.data() + BLUA32_IMAGE_TEXT_ADDRESS_OFFSET, textAddress);
	writeLE32(
		bytes.data() + BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET,
		static_cast<u32>(text.size())
	);

	u32 upvalueIndex = 0;
	for (u32 index = 0; index < source.functions.size(); ++index) {
		const Blua32TestFunction& function = source.functions[index];
		u8* record = bytes.data() + functionTableOffset + index * BLUA32_FUNCTION_RECORD_SIZE;
		writeLE32(
			record + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET,
			textAddress + function.firstWord * INSTRUCTION_BYTES
		);
		writeLE32(
			record + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET,
			function.wordCount * INSTRUCTION_BYTES
		);
		writeLE32(record + BLUA32_FUNCTION_NUM_PARAMS_OFFSET, function.numParams);
		writeLE32(record + BLUA32_FUNCTION_MAX_STACK_OFFSET, function.maxStack);
		writeLE32(
			record + BLUA32_FUNCTION_FLAGS_OFFSET,
			(function.isVararg ? BLUA32_FUNCTION_VARARG : 0u)
				| (function.staticClosure ? BLUA32_FUNCTION_STATIC : 0u)
		);
		writeLE32(
			record + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET,
			imageAddress + upvalueTableOffset + upvalueIndex * BLUA32_UPVALUE_RECORD_SIZE
		);
		writeLE32(
			record + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET,
			static_cast<u32>(function.upvalues.size())
		);
		writeLE32(record + BLUA32_FUNCTION_CONSTANT_BASE_OFFSET, constantRanges[index].first);
		writeLE32(record + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET, constantRanges[index].second);
		for (const Blua32UpvalueRecord& upvalue : function.upvalues) {
			writeLE32(
				bytes.data() + upvalueTableOffset + upvalueIndex * BLUA32_UPVALUE_RECORD_SIZE,
				(upvalue.inStack ? BLUA32_UPVALUE_IN_STACK_MASK : 0u)
					| (upvalue.immutable ? BLUA32_UPVALUE_IMMUTABLE_MASK : 0u) | upvalue.index
			);
			upvalueIndex += 1u;
		}
	}

	// Constant records and template values share the tag/payload encoding.
	const auto writeConstant = [&](u8* tag, u8* payload, const Blua32EncodedConstant& constant) {
		if (std::holds_alternative<std::monostate>(constant)) {
			writeLE32(tag, static_cast<u32>(Blua32ConstantTag::Nil));
		} else if (const auto* boolean = std::get_if<bool>(&constant)) {
			writeLE32(tag, static_cast<u32>(*boolean ? Blua32ConstantTag::True : Blua32ConstantTag::False));
		} else if (const auto* integer = std::get_if<i32>(&constant)) {
			writeLE32(tag, static_cast<u32>(Blua32ConstantTag::Integer));
			writeLE32(payload, static_cast<u32>(*integer));
		} else if (const auto* number = std::get_if<Blua32FloatConstant>(&constant)) {
			writeLE32(tag, static_cast<u32>(Blua32ConstantTag::Float));
			writeLE32(payload, number->bits);
		} else {
			writeLE32(tag, static_cast<u32>(Blua32ConstantTag::String));
			writeLE32(payload, stringRecordAddress(std::get<std::string>(constant)));
		}
	};
	for (u32 index = 0; index < constants.size(); ++index) {
		u8* record = bytes.data() + constantTableOffset + index * BLUA32_CONSTANT_RECORD_SIZE;
		writeConstant(record + BLUA32_CONSTANT_TAG_OFFSET, record + BLUA32_CONSTANT_PAYLOAD_OFFSET, constants[index]);
	}
	u8* templateRecord = bytes.data() + tableTemplateOffset;
	for (const auto& tableTemplate : source.tableTemplates) {
		writeLE32(templateRecord + BLUA32_TABLE_TEMPLATE_ARRAY_COUNT_OFFSET, static_cast<u32>(tableTemplate.array.size()));
		writeLE32(templateRecord + BLUA32_TABLE_TEMPLATE_ENTRY_COUNT_OFFSET, static_cast<u32>(tableTemplate.entries.size()));
		writeLE32(templateRecord + BLUA32_TABLE_TEMPLATE_KEYED_FIELD_COUNT_OFFSET, tableTemplate.keyedFields);
		u8* value = templateRecord + BLUA32_TABLE_TEMPLATE_HEADER_SIZE;
		const auto writeValue = [&](const Blua32EncodedConstant& constant) {
			writeConstant(value + BLUA32_TABLE_TEMPLATE_VALUE_TAG_OFFSET, value + BLUA32_TABLE_TEMPLATE_VALUE_PAYLOAD_OFFSET, constant);
			value += BLUA32_TABLE_TEMPLATE_VALUE_SIZE;
		};
		for (const auto& constant : tableTemplate.array) writeValue(constant);
		for (const auto& [key, constant] : tableTemplate.entries) { writeValue(key); writeValue(constant); }
		templateRecord = value;
	}

	auto writeNameTable = [&](u32 tableOffset, const std::vector<std::string>& names) {
		for (u32 index = 0; index < names.size(); ++index) {
			u8* record = bytes.data() + tableOffset + index * BLUA32_GLOBAL_NAME_RECORD_SIZE;
			writeLE32(record + BLUA32_GLOBAL_NAME_ADDRESS_OFFSET, stringRecordAddress(names[index]));
		}
	};
	writeNameTable(globalNameTableOffset, source.globalNames);
	writeNameTable(systemGlobalNameTableOffset, source.systemGlobalNames);
	for (std::string_view value : strings) {
		const u32 record = stringRecordAddress(value) - imageAddress;
		const u32 hash = fnv1a32(value);
		u8* bucket = bytes.data() + stringBucketOffset + 4u * (hash & (stringBucketCount - 1u));
		writeLE32(bytes.data() + record, BLUA32_STRING_RECORD_KIND | BLUA32_STRING_RECORD_ROM_FLAG);
		writeLE32(bytes.data() + record + BLUA32_STRING_HASH_OFFSET, hash);
		writeLE32(bytes.data() + record + BLUA32_STRING_LENGTH_OFFSET, static_cast<u32>(value.size()));
		writeLE32(bytes.data() + record + BLUA32_STRING_NEXT_OFFSET, readLE32(bucket));
		std::copy(value.begin(), value.end(), bytes.begin() + record + BLUA32_STRING_RECORD_HEADER_SIZE);
		writeLE32(bucket, imageAddress + record);
	}
	std::copy(text.begin(), text.end(), bytes.begin() + textOffset);
	return bytes;
}

auto encodeRom(
	RomImageDomain domain,
	std::span<const u8> image,
	std::span<const u8> toolingSymbols,
	const Blua32BootHeader& boot,
	const CartManifest& manifestConfig
) -> std::vector<u8> {
	const std::vector<u8> manifest = domain == RomImageDomain::Cartridge
		? encodeManifest(manifestConfig)
		: std::vector<u8>();
	RomTocPayload tocPayload;
	if (!image.empty()) {
		const AssetToken token = hashAssetId(BLUA32_IMAGE_ID);
		RomTocEntry entry;
		entry.resid = BLUA32_IMAGE_ID;
		entry.type = AssetType::Code;
		entry.id_token_lo = token.lo;
		entry.id_token_hi = token.hi;
		entry.start = BLUA32_TEST_IMAGE_OFFSET;
		entry.end = BLUA32_TEST_IMAGE_OFFSET
			+ static_cast<u32>(image.size());
		tocPayload.entries.push_back(std::move(entry));
	}
	const u32 symbolsOffset = alignOffset(
		BLUA32_TEST_IMAGE_OFFSET + static_cast<u32>(image.size()),
		0u,
		CART_ROM_WORD_ALIGNMENT
	);
	if (!toolingSymbols.empty()) {
		const AssetToken token = hashAssetId(BLUA32_SYMBOLS_IMAGE_ID);
		RomTocEntry entry;
		entry.resid = BLUA32_SYMBOLS_IMAGE_ID;
		entry.type = AssetType::Code;
		entry.id_token_lo = token.lo;
		entry.id_token_hi = token.hi;
		entry.start = symbolsOffset;
		entry.end = symbolsOffset + static_cast<u32>(toolingSymbols.size());
		tocPayload.entries.push_back(std::move(entry));
	}
	const std::vector<u8> toc = encodeRomToc(tocPayload);
	const u32 imageEnd = image.empty()
		? CART_ROM_HEADER_SIZE + static_cast<u32>(manifest.size())
		: BLUA32_TEST_IMAGE_OFFSET + static_cast<u32>(image.size());
	const u32 payloadEnd = toolingSymbols.empty()
		? imageEnd
		: symbolsOffset + static_cast<u32>(toolingSymbols.size());
	const u32 tocOffset = alignOffset(payloadEnd, 0u, CART_ROM_WORD_ALIGNMENT);
	std::vector<u8> rom(tocOffset + toc.size());
	std::copy(manifest.begin(), manifest.end(), rom.begin() + CART_ROM_HEADER_SIZE);
	if (!image.empty()) {
		std::copy(image.begin(), image.end(), rom.begin() + BLUA32_TEST_IMAGE_OFFSET);
	}
	if (!toolingSymbols.empty()) {
		std::copy(toolingSymbols.begin(), toolingSymbols.end(), rom.begin() + symbolsOffset);
	}
	std::copy(toc.begin(), toc.end(), rom.begin() + tocOffset);

	CartRomHeader header;
	header.headerSize = CART_ROM_HEADER_SIZE;
	header.manifestOffset = CART_ROM_HEADER_SIZE;
	header.manifestLength = static_cast<u32>(manifest.size());
	header.tocOffset = tocOffset;
	header.tocLength = static_cast<u32>(toc.size());
	header.dataOffset = image.empty() ? CART_ROM_HEADER_SIZE : BLUA32_TEST_IMAGE_OFFSET;
	header.dataLength = static_cast<u32>(image.size());
	header.blua32ImageOffset = boot.imageOffset;
	header.blua32ImageByteCount = boot.imageByteCount;
	header.blua32StartupFunctionAddress = boot.startupFunctionAddress;
	header.blua32IrqFunctionAddress = boot.irqFunctionAddress;
	header.blua32ExceptionFunctionAddress = boot.exceptionFunctionAddress;
	header.blua32StaticLayoutTokenLo = boot.staticLayoutTokenLo;
	header.blua32StaticLayoutTokenHi = boot.staticLayoutTokenHi;
	writeCartRomHeader(rom.data(), header);
	return rom;
}

} // namespace

auto encodeBlua32TestRom(
	RomImageDomain domain,
	const Blua32TestImage& image, u32 bssByteCount
) -> Blua32TestRom {
	CartManifest manifest;
	if (domain == RomImageDomain::Cartridge) {
		manifest.hardware.emplace_back(CartridgeRomDeviceConfig{});
	}
	return encodeBlua32TestRom(domain, image, manifest, bssByteCount);
}

auto encodeBlua32TestRom(
	RomImageDomain domain,
	const Blua32TestImage& image,
	const CartManifest& manifest, u32 bssByteCount
) -> Blua32TestRom {
	Blua32TestRom rom;
	const std::vector<u8> executable = encodeImage(domain, image, rom.functionAddresses, bssByteCount);
	rom.textAddress = readLE32(executable.data() + BLUA32_IMAGE_TEXT_ADDRESS_OFFSET);
	rom.boot.imageOffset = BLUA32_TEST_IMAGE_OFFSET;
	rom.boot.imageByteCount = static_cast<u32>(executable.size());
	rom.boot.startupFunctionAddress = rom.functionAddresses[image.startupFunctionIndex];
	rom.boot.irqFunctionAddress = rom.functionAddresses[image.irqFunctionIndex];
	rom.boot.exceptionFunctionAddress = rom.functionAddresses[image.exceptionFunctionIndex];
	rom.bytes = encodeRom(
		domain,
		executable,
		image.toolingSymbols,
		rom.boot,
		manifest
	);
	return rom;
}

void programBlua32TestResetVector(Blua32TestRom& rom, u32 functionIndex) {
	rom.boot.startupFunctionAddress = rom.functionAddresses[functionIndex];
	CartRomHeader header = parseCartHeader(rom.bytes.data(), rom.bytes.size());
	header.blua32StartupFunctionAddress = rom.boot.startupFunctionAddress;
	writeCartRomHeader(rom.bytes.data(), header);
}

auto encodeBlua32TestDataRom(const CartManifest& manifest) -> std::vector<u8> {
	return encodeRom(
		RomImageDomain::Cartridge,
		{},
		{},
		{},
		manifest
	);
}

auto encodeBlua32TestDataRom() -> std::vector<u8> {
	CartManifest manifest;
	manifest.hardware.emplace_back(CartridgeRomDeviceConfig{});
	return encodeBlua32TestDataRom(manifest);
}

} // namespace bmsx::test
