#include "blua32_test_rom.h"
#include "spec/blua32/builtin.h"
#include "spec/blua32/bytecode.h"

#include "common/endian.h"
#include "common/hash_fnv.h"
#include "common/serializer/binencoder.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/opcode.h"
#include "spec/blua32/static_table.h"
#include "spec/blua32/table_format.h"
#include "spec/blua32/value.h"
#include "machine/cpu/values/value.h"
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
	Blua32TestRom& rom, u32 bssByteCount, const Blua32TestRom* bios
) -> std::vector<u8> {
	std::vector<u32>& functionAddresses = rom.functionAddresses;
	const u32 imageAddress = (domain == RomImageDomain::System ? SYSTEM_ROM_BASE : CART_ROM_BASE) + BLUA32_TEST_IMAGE_OFFSET;
	// A system image declares the boot primitive slots reset fills, as every compiled system program does.
	std::vector<std::string> systemGlobalNames = source.systemGlobalNames;
	if (domain == RomImageDomain::System) {
		for (const LuaBootPrimitive& primitive : LUA_BOOT_PRIMITIVES) {
			if (std::find(systemGlobalNames.begin(), systemGlobalNames.end(), primitive.name) == systemGlobalNames.end())
				systemGlobalNames.emplace_back(primitive.name);
		}
	}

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
	const u32 constantTableOffset = alignOffset(offset, imageAddress, BLUA32_CONSTANT_ALIGNMENT);
	offset = constantTableOffset
		+ static_cast<u32>(constants.size()) * BLUA32_CONSTANT_RECORD_SIZE;
	const u32 globalNameTableOffset = alignOffset(offset, imageAddress, BLUA32_GLOBAL_NAME_ALIGNMENT);
	offset = globalNameTableOffset
		+ static_cast<u32>(source.globalNames.size()) * BLUA32_GLOBAL_NAME_RECORD_SIZE;
	const u32 systemGlobalNameTableOffset = alignOffset(offset, imageAddress, BLUA32_GLOBAL_NAME_ALIGNMENT);
	offset = systemGlobalNameTableOffset
		+ static_cast<u32>(systemGlobalNames.size()) * BLUA32_GLOBAL_NAME_RECORD_SIZE;

	// A record's place: an address for a String the image's base holds (the
	// machine strings at their spec places, else the BIOS's), else an offset
	// in the own string area.
	std::unordered_map<std::string_view, u32> stringOffsetByValue;
	std::unordered_map<std::string_view, u32> baseStringAddressByValue;
	std::vector<std::string_view> strings;
	u32 stringRecordBytes = 0;
	for (size_t name = 0; name < MACHINE_STRING_COUNT; ++name) {
		baseStringAddressByValue.emplace(MACHINE_STRING_TEXTS[name], MACHINE_STRING_ADDRESSES[name]);
		if (domain == RomImageDomain::System) strings.push_back(MACHINE_STRING_TEXTS[name]);
	}
	if (bios != nullptr) {
		for (const auto& [value, address] : bios->strings) baseStringAddressByValue.emplace(value, address);
	}
	const auto internString = [&](std::string_view value) {
		if (baseStringAddressByValue.contains(value) || !stringOffsetByValue.try_emplace(value, stringRecordBytes).second) return;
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
	for (const std::string& name : systemGlobalNames) {
		internString(name);
	}

	const u32 stringBucketOffset = alignOffset(offset, imageAddress, 4u);
	const u32 stringBucketCount = std::bit_ceil(std::max<u32>(1u, static_cast<u32>(strings.size())));
	const u32 stringRecordOffset = alignOffset(stringBucketOffset + 4u * stringBucketCount,
		imageAddress, BLUA32_STRING_RECORD_ALIGNMENT);
	offset = stringRecordOffset + stringRecordBytes;
	const u32 tableTemplateOffset = alignOffset(offset, imageAddress, BLUA32_TABLE_TEMPLATE_ALIGNMENT);
	offset = tableTemplateOffset;
	std::vector<LinkedTableTemplate> linkedTemplates;
	linkedTemplates.reserve(source.tableTemplates.size());
	for (const auto& tableTemplate : source.tableTemplates) {
		linkedTemplates.emplace_back(static_cast<u32>(tableTemplate.array.size()), tableTemplate.keyedFields);
		offset += linkedTemplates.back().byteCount();
	}
	const u32 textOffset = alignOffset(offset, imageAddress, source.textAlignment);
	const u32 imageByteCount = textOffset + static_cast<u32>(source.text.size());
	const u32 functionTableAddress = imageAddress + functionTableOffset;
	const u32 stringAddress = imageAddress + stringRecordOffset;
	const auto stringRecordAddress = [&](std::string_view value) -> u32 {
		const auto linked = baseStringAddressByValue.find(value);
		return linked != baseStringAddressByValue.end() ? linked->second : stringAddress + stringOffsetByValue.at(value);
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
		static_cast<u32>(systemGlobalNames.size())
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
				| (function.programEntry ? BLUA32_FUNCTION_PROGRAM_ENTRY : 0u)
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

	// Constant records and template values are Values with final String ids.
	const auto constantValue = [&](const Blua32EncodedConstant& constant) -> Value {
		if (std::holds_alternative<std::monostate>(constant)) return valueNil();
		if (const auto* boolean = std::get_if<bool>(&constant)) return valueFromTag(*boolean ? ValueTag::True : ValueTag::False);
		if (const auto* integer = std::get_if<i32>(&constant)) return valueFromTag(ValueTag::Integer, static_cast<u32>(*integer));
		if (const auto* number = std::get_if<Blua32FloatConstant>(&constant)) return valueFromTag(ValueTag::Float, number->bits);
		if (const auto* builtin = std::get_if<Blua32BuiltinConstant>(&constant)) return valueFromTag(ValueTag::BuiltinFunction, builtin->id);
		if (const auto* function = std::get_if<Blua32RomFunctionConstant>(&constant)) return valueFromTag(ValueTag::RomFunction, function->address);
		if (const auto* table = std::get_if<Blua32RomTableConstant>(&constant)) return valueFromTag(ValueTag::RomTable, table->address);
		return valueString(stringRecordAddress(std::get<std::string>(constant)));
	};
	for (u32 index = 0; index < constants.size(); ++index) {
		LinkedTableTemplate::writeValue(bytes.data() + constantTableOffset + index * BLUA32_CONSTANT_RECORD_SIZE, constantValue(constants[index]));
	}
	u32 templateOffset = tableTemplateOffset;
	for (size_t index = 0; index < source.tableTemplates.size(); ++index) {
		const auto& tableTemplate = source.tableTemplates[index];
		LinkedTableTemplate& linked = linkedTemplates[index];
		for (u32 slot = 0; slot < tableTemplate.array.size(); ++slot) {
			linked.set(valueFromTag(ValueTag::Integer, slot + 1u), constantValue(tableTemplate.array[slot]));
		}
		for (const auto& [key, value] : tableTemplate.entries) linked.set(constantValue(key), constantValue(value));
		linked.finish();
		linked.write(bytes.data() + templateOffset);
		templateOffset += linked.byteCount();
	}

	auto writeNameTable = [&](u32 tableOffset, const std::vector<std::string>& names) {
		for (u32 index = 0; index < names.size(); ++index) {
			u8* record = bytes.data() + tableOffset + index * BLUA32_GLOBAL_NAME_RECORD_SIZE;
			writeLE32(record + BLUA32_GLOBAL_NAME_ADDRESS_OFFSET, stringRecordAddress(names[index]));
		}
	};
	writeNameTable(globalNameTableOffset, source.globalNames);
	writeNameTable(systemGlobalNameTableOffset, systemGlobalNames);
	for (std::string_view value : strings) {
		rom.strings.emplace(std::string(value), stringRecordAddress(value));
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
	writeCartRomHeader(rom.data(), header);
	return rom;
}

} // namespace

// No constant is a table: the marker cannot be a template value.
constexpr Value TEMPLATE_NIL_MARKER = valueFromTag(ValueTag::Table);

LinkedTableTemplate::LinkedTableTemplate(u32 arraySize, u32 keyedFields)
	: m_array(arraySize, valueNil()),
	  m_nodes(tableHashCapacity(keyedFields), TableNode{valueNil(), valueNil(), TABLE_NODE_CHAIN_END}),
	  m_free(static_cast<i32>(m_nodes.size()) - 1) {}

void LinkedTableTemplate::set(Value rawKey, Value value) {
	const Value key = canonicalTableKey(rawKey);
	if (valueTag(key) == ValueTag::Integer && valuePayload(key) - 1u < m_array.size()) {
		m_array[valuePayload(key) - 1u] = value;
		return;
	}
	if (isNil(value) && valueTag(key) == ValueTag::String) value = TEMPLATE_NIL_MARKER;
	const i32 main = static_cast<i32>(hashCanonicalTableKey(key) & (m_nodes.size() - 1u));
	i32 slot = main;
	do {
		if (m_nodes[static_cast<size_t>(slot)].key == key) break;
		slot = m_nodes[static_cast<size_t>(slot)].next;
	} while (slot >= 0);
	if (slot < 0) slot = insertKey(main, key);
	m_nodes[static_cast<size_t>(slot)].value = value;
}

void LinkedTableTemplate::finish() {
	for (TableNode& node : m_nodes) {
		if (node.value == TEMPLATE_NIL_MARKER) node.value = valueNil();
		else if (!isNil(node.value) && node.key == valueString(NEW_INDEX_KEY)) m_newIndexAbsent = 0u;
	}
}

TableTemplate LinkedTableTemplate::view() const {
	return {m_array.data(), m_nodes.data(), static_cast<u32>(m_array.size()), static_cast<u32>(m_nodes.size()),
		m_free, static_cast<u8>(m_newIndexAbsent)};
}

u32 LinkedTableTemplate::byteCount() const {
	return static_cast<u32>(blua32TableTemplateBytes(m_array.size(), m_nodes.size()));
}

void LinkedTableTemplate::write(u8* record) const {
	writeLE32(record + BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET, static_cast<u32>(m_array.size()));
	writeLE32(record + BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET, static_cast<u32>(m_nodes.size()));
	writeLE32(record + BLUA32_TABLE_TEMPLATE_FREE_OFFSET, static_cast<u32>(m_free));
	writeLE32(record + BLUA32_TABLE_TEMPLATE_BORDER_OFFSET,
		staticTableBorder(m_array.data(), static_cast<u32>(m_array.size()), m_nodes.data(), static_cast<u32>(m_nodes.size())));
	u8* at = record + BLUA32_TABLE_TEMPLATE_HEADER_SIZE;
	for (const Value value : m_array) {
		writeValue(at, value);
		at += BLUA32_TABLE_TEMPLATE_VALUE_SIZE;
	}
	for (const TableNode& node : m_nodes) {
		writeValue(at, node.value);
		writeValue(at + offsetof(TableNode, key), node.key);
		writeLE32(at + static_cast<u32>(HashNodeField::Link), static_cast<u32>(node.next));
		at += BLUA32_TABLE_TEMPLATE_NODE_SIZE;
	}
}

void LinkedTableTemplate::writeValue(u8* at, Value value) {
	writeLE32(at + BLUA32_CONSTANT_PAYLOAD_OFFSET, valuePayload(value));
	writeLE32(at + BLUA32_CONSTANT_TAG_OFFSET, static_cast<u32>(valueTag(value)));
}

i32 LinkedTableTemplate::home(i32 slot) const {
	return static_cast<i32>(hashCanonicalTableKey(m_nodes[static_cast<size_t>(slot)].key) & (m_nodes.size() - 1u));
}

bool LinkedTableTemplate::live(i32 slot) const { return !isNil(m_nodes[static_cast<size_t>(slot)].value); }

i32& LinkedTableTemplate::next(i32 slot) { return m_nodes[static_cast<size_t>(slot)].next; }

// table.cpp insertAbsentHashKey, lj_tab.c lj_tab_newkey.
i32 LinkedTableTemplate::insertKey(i32 main, Value key) {
	if (!live(main)) {
		m_nodes[static_cast<size_t>(main)].key = key;
		return main;
	}
	i32 slot = m_free;
	while (slot >= 0 && !isNil(m_nodes[static_cast<size_t>(slot)].key)) --slot;
	m_free = slot - (slot >= 0 ? 1 : 0);
	const i32 occupied = home(main);
	if (occupied == main) {
		m_nodes[static_cast<size_t>(slot)].key = key;
		next(slot) = next(main);
		next(main) = slot;
		return slot;
	}
	m_nodes[static_cast<size_t>(slot)].value = m_nodes[static_cast<size_t>(main)].value;
	m_nodes[static_cast<size_t>(slot)].key = m_nodes[static_cast<size_t>(main)].key;
	next(slot) = next(main);
	i32 previous = occupied;
	while (next(previous) != main) previous = next(previous);
	next(previous) = slot;
	next(main) = TABLE_NODE_CHAIN_END;
	m_nodes[static_cast<size_t>(main)].value = valueNil();
	i32 anchor = slot;
	for (i32 n; (n = next(anchor)) >= 0; anchor = n) {
		if (!live(n) || home(n) != main) continue;
		next(anchor) = next(n);
		next(n) = next(main);
		next(main) = n;
		while ((n = next(anchor)) >= 0) {
			if (live(n)) {
				const i32 h = home(n);
				if (h != anchor && h != n) {
					next(anchor) = next(n);
					next(n) = next(h);
					next(h) = n;
					continue;
				}
			}
			anchor = n;
		}
		break;
	}
	m_nodes[static_cast<size_t>(main)].key = key;
	return main;
}

auto encodeBlua32TestRom(
	RomImageDomain domain,
	const Blua32TestImage& image, u32 bssByteCount, const Blua32TestRom* bios
) -> Blua32TestRom {
	CartManifest manifest;
	if (domain == RomImageDomain::Cartridge) {
		manifest.hardware.emplace_back(CartridgeRomDeviceConfig{});
	}
	return encodeBlua32TestRom(domain, image, manifest, bssByteCount, bios);
}

auto encodeBlua32TestRom(
	RomImageDomain domain,
	const Blua32TestImage& image,
	const CartManifest& manifest, u32 bssByteCount, const Blua32TestRom* bios
) -> Blua32TestRom {
	Blua32TestRom rom;
	const std::vector<u8> executable = encodeImage(domain, image, rom, bssByteCount, bios);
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
