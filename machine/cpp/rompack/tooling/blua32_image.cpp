#include "blua32_image.h"

#include "common/endian.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/rom_header.h"

#include <algorithm>
#include <bit>
#include <numeric>
#include <utility>

namespace bmsx {
namespace {

auto imageOffset(u32 address, u64 byteCount, u32 imageAddress, u32 imageByteCount) -> u32 {
	if (address < imageAddress) {
		throw BMSX_RUNTIME_ERROR("BLua32 image record points outside the executable image.");
	}
	const u32 offset = address - imageAddress;
	if (offset > imageByteCount || byteCount > imageByteCount - offset) {
		throw BMSX_RUNTIME_ERROR("BLua32 image record points outside the executable image.");
	}
	return offset;
}

auto decodeString(
	std::span<const u8> bytes,
	const Blua32ImageHeader& header,
	u32 imageAddress,
	u32 address
) -> std::string {
	const u32 offset = imageOffset(address, BLUA32_STRING_RECORD_HEADER_SIZE, imageAddress, header.imageByteCount);
	const u8* record = bytes.data() + offset;
	if ((address & (BLUA32_STRING_RECORD_ALIGNMENT - 1u)) != 0u
		|| readLE32(record) != (BLUA32_STRING_RECORD_KIND | BLUA32_STRING_RECORD_ROM_FLAG)) {
		throw BMSX_RUNTIME_ERROR("BLua32 ROM String header is invalid.");
	}
	const u32 byteCount = readLE32(record + BLUA32_STRING_LENGTH_OFFSET);
	imageOffset(address, static_cast<u64>(BLUA32_STRING_RECORD_HEADER_SIZE) + byteCount, imageAddress, header.imageByteCount);
	return std::string(reinterpret_cast<const char*>(record + BLUA32_STRING_RECORD_HEADER_SIZE), byteCount);
}

auto decodeNames(
	std::span<const u8> bytes,
	const Blua32ImageHeader& header,
	u32 imageAddress,
	u32 tableAddress,
	u32 count
) -> std::vector<std::string> {
	const u32 tableOffset = tableAddress - imageAddress;
	std::vector<std::string> names;
	names.reserve(count);
	for (u32 index = 0; index < count; ++index) {
		const u8* record = bytes.data() + tableOffset + index * BLUA32_GLOBAL_NAME_RECORD_SIZE;
		names.push_back(decodeString(
			bytes,
			header,
			imageAddress,
			readLE32(record + BLUA32_GLOBAL_NAME_ADDRESS_OFFSET)
		));
	}
	return names;
}

} // namespace

auto decodeBlua32BootHeader(std::span<const u8> bytes) -> Blua32BootHeader {
	Blua32BootHeader header;
	header.imageOffset = readLE32(
		bytes.data() + BMSX_ROM_HEADER_BLUA32_IMAGE_OFFSET
	);
	header.imageByteCount = readLE32(
		bytes.data() + BMSX_ROM_HEADER_BLUA32_IMAGE_BYTE_COUNT_OFFSET
	);
	header.startupFunctionAddress = readLE32(
		bytes.data() + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET
	);
	header.irqFunctionAddress = readLE32(
		bytes.data() + BMSX_ROM_HEADER_BLUA32_IRQ_FUNCTION_ADDRESS_OFFSET
	);
	header.exceptionFunctionAddress = readLE32(
		bytes.data() + BMSX_ROM_HEADER_BLUA32_EXCEPTION_FUNCTION_ADDRESS_OFFSET
	);
	header.staticLayoutTokenLo = readLE32(
		bytes.data() + BMSX_ROM_HEADER_BLUA32_STATIC_LAYOUT_TOKEN_LO_OFFSET
	);
	header.staticLayoutTokenHi = readLE32(
		bytes.data() + BMSX_ROM_HEADER_BLUA32_STATIC_LAYOUT_TOKEN_HI_OFFSET
	);
	return header;
}

auto decodeBlua32RomImage(std::span<const u8> bytes, u32 romBaseAddress) -> std::optional<Blua32ImageLayout> {
	const Blua32BootHeader boot = decodeBlua32BootHeader(bytes);
	if (boot.imageOffset == 0u) {
		return std::nullopt;
	}
	return decodeBlua32Image(
		bytes.subspan(boot.imageOffset, boot.imageByteCount),
		romBaseAddress + boot.imageOffset
	);
}

auto decodeBlua32Image(std::span<const u8> bytes, u32 imageAddress) -> Blua32ImageLayout {
	if (bytes.size() < BLUA32_IMAGE_HEADER_SIZE) {
		throw BMSX_RUNTIME_ERROR("BLua32 image is smaller than its header.");
	}
	if (readLE32(bytes.data() + BLUA32_IMAGE_MAGIC_OFFSET) != BLUA32_IMAGE_MAGIC) {
		throw BMSX_RUNTIME_ERROR("BLua32 image magic is invalid.");
	}

	Blua32ImageLayout image;
	image.address = imageAddress;
	image.bytes = bytes;
	Blua32ImageHeader& header = image.header;
	header.imageByteCount = readLE32(bytes.data() + BLUA32_IMAGE_BYTE_COUNT_OFFSET);
	header.flags = readLE32(bytes.data() + BLUA32_IMAGE_FLAGS_OFFSET);
	header.functionTableAddress = readLE32(
		bytes.data() + BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET
	);
	header.functionCount = readLE32(bytes.data() + BLUA32_IMAGE_FUNCTION_COUNT_OFFSET);
	header.constantTableAddress = readLE32(
		bytes.data() + BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET
	);
	header.constantCount = readLE32(bytes.data() + BLUA32_IMAGE_CONSTANT_COUNT_OFFSET);
	header.globalNameTableAddress = readLE32(
		bytes.data() + BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET
	);
	header.globalNameCount = readLE32(
		bytes.data() + BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET
	);
	header.systemGlobalNameTableAddress = readLE32(
		bytes.data() + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET
	);
	header.systemGlobalNameCount = readLE32(
		bytes.data() + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET
	);
	header.stringBucketAddress = readLE32(bytes.data() + BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET);
	header.stringBucketCount = readLE32(
		bytes.data() + BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET
	);
	header.rodataAddress = readLE32(bytes.data() + BLUA32_IMAGE_RODATA_ADDRESS_OFFSET);
	header.rodataByteCount = readLE32(
		bytes.data() + BLUA32_IMAGE_RODATA_BYTE_COUNT_OFFSET
	);
	header.dataLoadAddress = readLE32(
		bytes.data() + BLUA32_IMAGE_DATA_LOAD_ADDRESS_OFFSET
	);
	header.dataByteCount = readLE32(bytes.data() + BLUA32_IMAGE_DATA_BYTE_COUNT_OFFSET);
	header.dataAddress = readLE32(bytes.data() + BLUA32_IMAGE_DATA_ADDRESS_OFFSET);
	header.bssAddress = readLE32(bytes.data() + BLUA32_IMAGE_BSS_ADDRESS_OFFSET);
	header.bssByteCount = readLE32(bytes.data() + BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET);
	header.textAddress = readLE32(bytes.data() + BLUA32_IMAGE_TEXT_ADDRESS_OFFSET);
	header.textByteCount = readLE32(bytes.data() + BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET);
	header.initFunctionAddress = readLE32(bytes.data() + BLUA32_IMAGE_INIT_FUNCTION_ADDRESS_OFFSET);
	header.tableTemplateAddress = readLE32(bytes.data() + BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET);
	header.tableTemplateCount = readLE32(bytes.data() + BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET);

	if (header.imageByteCount != bytes.size()) {
		throw BMSX_RUNTIME_ERROR("BLua32 image byte count does not match its ROM record.");
	}
	if ((header.functionTableAddress & (BLUA32_FUNCTION_ALIGNMENT - 1u)) != 0u) {
		throw BMSX_RUNTIME_ERROR("BLua32 function table is not aligned.");
	}
	if ((header.textAddress & 3u) != 0u || (header.textByteCount & 3u) != 0u) {
		throw BMSX_RUNTIME_ERROR("BLua32 text is not word aligned.");
	}

	const u32 functionTableOffset = imageOffset(
		header.functionTableAddress,
		static_cast<u64>(header.functionCount) * BLUA32_FUNCTION_RECORD_SIZE,
		imageAddress,
		header.imageByteCount
	);
	imageOffset(header.constantTableAddress, static_cast<u64>(header.constantCount) * BLUA32_CONSTANT_RECORD_SIZE, imageAddress, header.imageByteCount);
	imageOffset(header.globalNameTableAddress, static_cast<u64>(header.globalNameCount) * BLUA32_GLOBAL_NAME_RECORD_SIZE, imageAddress, header.imageByteCount);
	imageOffset(header.systemGlobalNameTableAddress, static_cast<u64>(header.systemGlobalNameCount) * BLUA32_GLOBAL_NAME_RECORD_SIZE, imageAddress, header.imageByteCount);
	if ((header.stringBucketAddress & 3u) != 0u || !std::has_single_bit(header.stringBucketCount)) {
		throw BMSX_RUNTIME_ERROR("BLua32 String bucket table is invalid.");
	}
	imageOffset(header.stringBucketAddress, 4ull * header.stringBucketCount, imageAddress, header.imageByteCount);
	const u32 rodataOffset = imageOffset(header.rodataAddress, header.rodataByteCount, imageAddress, header.imageByteCount);
	const u32 dataLoadOffset = imageOffset(header.dataLoadAddress, header.dataByteCount, imageAddress, header.imageByteCount);
	const u32 textOffset = imageOffset(header.textAddress, header.textByteCount, imageAddress, header.imageByteCount);
	image.rodataBytes = bytes.subspan(rodataOffset, header.rodataByteCount);
	image.dataLoadBytes = bytes.subspan(dataLoadOffset, header.dataByteCount);
	image.textBytes = bytes.subspan(textOffset, header.textByteCount);

	image.functions.reserve(header.functionCount);
	for (u32 index = 0; index < header.functionCount; ++index) {
		const u8* record = bytes.data() + functionTableOffset + index * BLUA32_FUNCTION_RECORD_SIZE;
		Blua32FunctionRecord function;
		function.address = header.functionTableAddress + index * BLUA32_FUNCTION_RECORD_SIZE;
		function.codeAddress = readLE32(record + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
		function.codeByteCount = readLE32(
			record + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET
		);
		function.numParams = readLE32(record + BLUA32_FUNCTION_NUM_PARAMS_OFFSET);
		function.maxStack = readLE32(record + BLUA32_FUNCTION_MAX_STACK_OFFSET);
		function.constantBase = readLE32(record + BLUA32_FUNCTION_CONSTANT_BASE_OFFSET);
		function.constantCount = readLE32(record + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET);
		if (function.constantBase > header.constantCount
			|| function.constantCount > header.constantCount - function.constantBase) {
			throw BMSX_RUNTIME_ERROR("BLua32 function constant range is invalid.");
		}
		const u32 flags = readLE32(record + BLUA32_FUNCTION_FLAGS_OFFSET);
		function.isVararg = (flags & BLUA32_FUNCTION_VARARG) != 0u;
		function.staticClosure = (flags & BLUA32_FUNCTION_STATIC) != 0u;
		const u32 upvalueTableAddress = readLE32(
			record + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET
		);
		const u32 upvalueCount = readLE32(record + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET);
		if ((function.codeAddress & 3u) != 0u
			|| (function.codeByteCount & 3u) != 0u
			|| function.codeAddress < header.textAddress
			|| static_cast<u64>(function.codeAddress) + function.codeByteCount
				> static_cast<u64>(header.textAddress) + header.textByteCount) {
			throw BMSX_RUNTIME_ERROR("BLua32 function text range is invalid.");
		}
		const u32 upvalueTableOffset = imageOffset(
			upvalueTableAddress,
			static_cast<u64>(upvalueCount) * BLUA32_UPVALUE_RECORD_SIZE,
			imageAddress,
			header.imageByteCount
		);
		function.upvalues.reserve(upvalueCount);
		for (u32 upvalueIndex = 0; upvalueIndex < upvalueCount; ++upvalueIndex) {
			const u32 word = readLE32(bytes.data() + upvalueTableOffset + upvalueIndex * BLUA32_UPVALUE_RECORD_SIZE);
			function.upvalues.push_back(Blua32UpvalueRecord{
				(word & BLUA32_UPVALUE_IN_STACK_MASK) != 0u,
				word & BLUA32_UPVALUE_INDEX_MASK,
				(word & BLUA32_UPVALUE_IMMUTABLE_MASK) != 0u,
			});
		}
		image.functions.push_back(std::move(function));
	}

	image.functionsByCodeAddress.resize(header.functionCount);
	std::iota(image.functionsByCodeAddress.begin(), image.functionsByCodeAddress.end(), 0u);
	std::sort(image.functionsByCodeAddress.begin(), image.functionsByCodeAddress.end(),
		[&](u32 left, u32 right) {
			const auto a = image.functions[left].codeAddress, b = image.functions[right].codeAddress;
			return a < b || (a == b && left < right);
		});

	const auto decodeConstant = [&](const u8* tag, const u8* payload) -> Blua32EncodedConstant {
		switch (static_cast<Blua32ConstantTag>(readLE32(tag))) {
			case Blua32ConstantTag::Nil: return std::monostate{};
			case Blua32ConstantTag::False: return false;
			case Blua32ConstantTag::True: return true;
			case Blua32ConstantTag::Integer: return static_cast<i32>(readLE32(payload));
			case Blua32ConstantTag::Float: return Blua32FloatConstant{readLE32(payload)};
			case Blua32ConstantTag::String: return decodeString(bytes, header, imageAddress, readLE32(payload));
		}
		throw BMSX_RUNTIME_ERROR("BLua32 constant tag is invalid.");
	};

	const u32 constantTableOffset = header.constantTableAddress - imageAddress;
	image.constants.reserve(header.constantCount);
	for (u32 index = 0; index < header.constantCount; ++index) {
		const u8* record = bytes.data() + constantTableOffset + index * BLUA32_CONSTANT_RECORD_SIZE;
		image.constants.push_back(decodeConstant(record + BLUA32_CONSTANT_TAG_OFFSET, record + BLUA32_CONSTANT_PAYLOAD_OFFSET));
	}

	image.tableTemplates.resize(header.tableTemplateCount);
	u32 templateAddress = header.tableTemplateAddress;
	for (Blua32TableTemplate& tableTemplate : image.tableTemplates) {
		const u8* record = bytes.data() + imageOffset(templateAddress, BLUA32_TABLE_TEMPLATE_HEADER_SIZE, imageAddress, header.imageByteCount);
		const u32 arrayCount = readLE32(record + BLUA32_TABLE_TEMPLATE_ARRAY_COUNT_OFFSET);
		const u32 entryCount = readLE32(record + BLUA32_TABLE_TEMPLATE_ENTRY_COUNT_OFFSET);
		const u64 byteCount = blua32TableTemplateBytes(arrayCount, entryCount);
		imageOffset(templateAddress, byteCount, imageAddress, header.imageByteCount);
		tableTemplate.keyedFields = readLE32(record + BLUA32_TABLE_TEMPLATE_KEYED_FIELD_COUNT_OFFSET);
		const u8* value = record + BLUA32_TABLE_TEMPLATE_HEADER_SIZE;
		for (u64 index = 0; index < arrayCount + 2ull * entryCount; ++index, value += BLUA32_TABLE_TEMPLATE_VALUE_SIZE) {
			(index < arrayCount ? tableTemplate.array : tableTemplate.entries).push_back(
				decodeConstant(value + BLUA32_TABLE_TEMPLATE_VALUE_TAG_OFFSET, value + BLUA32_TABLE_TEMPLATE_VALUE_PAYLOAD_OFFSET));
		}
		templateAddress += static_cast<u32>(byteCount);
	}

	image.globalNames = decodeNames(
		bytes,
		header,
		imageAddress,
		header.globalNameTableAddress,
		header.globalNameCount
	);
	image.systemGlobalNames = decodeNames(
		bytes,
		header,
		imageAddress,
		header.systemGlobalNameTableAddress,
		header.systemGlobalNameCount
	);
	return image;
}

} // namespace bmsx
