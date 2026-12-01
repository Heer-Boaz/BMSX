#include "blua32_image.h"
#include "spec/blua32/metadata_address.h"
#include <unordered_map>
#include <unordered_set>

#include "common/endian.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/rom_header.h"

#include <bit>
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

auto decodeBlua32RomImage(std::span<const u8> bytes, u32 romBaseAddress, ExecutionDomainId domain) -> std::optional<Blua32ImageLayout> {
	const Blua32BootHeader boot = decodeBlua32BootHeader(bytes);
	if (boot.imageOffset == 0u) {
		return std::nullopt;
	}
	return decodeBlua32Image(
		bytes.subspan(boot.imageOffset, boot.imageByteCount),
		romBaseAddress + boot.imageOffset, domain
	);
}

auto decodeBlua32Image(std::span<const u8> bytes, u32 imageAddress, ExecutionDomainId domain) -> Blua32ImageLayout {
	if (bytes.size() < BLUA32_IMAGE_HEADER_SIZE) {
		throw BMSX_RUNTIME_ERROR("BLua32 image is smaller than its header.");
	}
	if (readLE32(bytes.data() + BLUA32_IMAGE_MAGIC_OFFSET) != BLUA32_IMAGE_MAGIC) {
		throw BMSX_RUNTIME_ERROR("BLua32 image magic is invalid.");
	}

	Blua32ImageLayout image;
	image.domain = domain;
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
	header.typeDirectoryAddress = readLE32(bytes.data() + BLUA32_IMAGE_TYPE_DIRECTORY_ADDRESS_OFFSET);
	header.typeCount = readLE32(bytes.data() + BLUA32_IMAGE_TYPE_COUNT_OFFSET);
	header.signatureDirectoryAddress = readLE32(bytes.data() + BLUA32_IMAGE_SIGNATURE_DIRECTORY_ADDRESS_OFFSET);
	header.signatureCount = readLE32(bytes.data() + BLUA32_IMAGE_SIGNATURE_COUNT_OFFSET);
	header.contractManifestAddress = readLE32(bytes.data() + BLUA32_IMAGE_CONTRACT_MANIFEST_ADDRESS_OFFSET);
	header.contractManifestByteCount = readLE32(bytes.data() + BLUA32_IMAGE_CONTRACT_MANIFEST_BYTE_COUNT_OFFSET);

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

	static_cast<Blua32TypeMetadata&>(image) = readBlua32TypeMetadata(bytes, imageAddress, header, domain);
	const auto bind = [&](u32 address) {
		if ((address & 0xc0000000u) != 0) throw BMSX_RUNTIME_ERROR("Immutable BLua32 image contains a socket-qualified metadata address.");
		return bindBlua32MetadataAddress(address, domain);
	};
	std::unordered_map<u32, const Blua32SignatureDescriptor*> signatures;
	std::unordered_map<u32, const Blua32TypeDescriptor*> environments;
	std::unordered_set<u32> sourceIds;
	for (const auto& signature : image.signatures) signatures.emplace(signature.address, &signature);
	for (const auto& type : image.types) if (type.descriptorKind == 3) environments.emplace(type.address, &type);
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
		const u32 flags = readLE32(record + BLUA32_FUNCTION_FLAGS_OFFSET);
		function.isVararg = (flags & BLUA32_FUNCTION_VARARG) != 0u;
		function.staticClosure = (flags & BLUA32_FUNCTION_STATIC) != 0u;
		function.captureTableAddress = bind(readLE32(record + BLUA32_FUNCTION_CAPTURE_TABLE_ADDRESS_OFFSET));
		function.captureCount = readLE32(record + BLUA32_FUNCTION_CAPTURE_COUNT_OFFSET);
		function.stackMapTableAddress = readLE32(record + BLUA32_FUNCTION_STACK_MAP_ADDRESS_OFFSET);
		function.signatureAddress = bind(readLE32(record + BLUA32_FUNCTION_SIGNATURE_OFFSET));
		function.environmentTypeAddress = bind(readLE32(record + BLUA32_FUNCTION_ENVIRONMENT_TYPE_OFFSET));
		function.sourceFunctionId = readLE32(record + BLUA32_FUNCTION_SOURCE_ID_OFFSET);
		const auto signature = signatures.find(function.signatureAddress);
		if (signature == signatures.end() || signature->second->parameters.size() != function.numParams
			|| signature->second->variadic != function.isVararg || readLE32(record + BLUA32_FUNCTION_RESERVED_OFFSET) != 0
			|| !sourceIds.insert(function.sourceFunctionId).second)
			throw BMSX_RUNTIME_ERROR("BLua32 function signature or source identity is invalid.");
		if (function.environmentTypeAddress == 0) {
			if (function.captureTableAddress != 0 || function.captureCount != 0)
				throw BMSX_RUNTIME_ERROR("Environment-free BLua32 function has captures.");
		} else {
			const auto environment = environments.find(function.environmentTypeAddress);
			if (environment == environments.end() || environment->second->fieldTableAddress != function.captureTableAddress
				|| environment->second->fields.size() != function.captureCount)
				throw BMSX_RUNTIME_ERROR("BLua32 function captures differ from its typed environment.");
			function.captures = environment->second->fields;
		}
		if ((function.codeAddress & 3u) != 0u
			|| (function.codeByteCount & 3u) != 0u
			|| function.codeAddress < header.textAddress
			|| static_cast<u64>(function.codeAddress) + function.codeByteCount
				> static_cast<u64>(header.textAddress) + header.textByteCount) {
			throw BMSX_RUNTIME_ERROR("BLua32 function text range is invalid.");
		}

		image.functions.push_back(std::move(function));
	}

	const u32 constantTableOffset = header.constantTableAddress - imageAddress;
	image.constants.reserve(header.constantCount);
	for (u32 index = 0; index < header.constantCount; ++index) {
		const u8* record = bytes.data() + constantTableOffset + index * BLUA32_CONSTANT_RECORD_SIZE;
		switch (static_cast<Blua32ConstantTag>(
			readLE32(record + BLUA32_CONSTANT_TAG_OFFSET)
		)) {
			case Blua32ConstantTag::Nil:
				image.constants.emplace_back(std::monostate{});
				break;
			case Blua32ConstantTag::False:
				image.constants.emplace_back(false);
				break;
			case Blua32ConstantTag::True:
				image.constants.emplace_back(true);
				break;
			case Blua32ConstantTag::Integer:
				image.constants.emplace_back(static_cast<i32>(readLE32(record + BLUA32_CONSTANT_PAYLOAD_OFFSET)));
				break;
			case Blua32ConstantTag::Float:
				image.constants.emplace_back(Blua32FloatConstant{readLE32(record + BLUA32_CONSTANT_PAYLOAD_OFFSET)});
				break;
			case Blua32ConstantTag::CodeFunction:
				image.constants.emplace_back(Blua32CodeFunctionConstant{readLE32(record + BLUA32_CONSTANT_PAYLOAD_OFFSET)});
				break;
			case Blua32ConstantTag::TypeDescriptor:
				image.constants.emplace_back(Blua32TypeDescriptorConstant{bind(readLE32(record + BLUA32_CONSTANT_PAYLOAD_OFFSET))});
				break;
			case Blua32ConstantTag::SignatureDescriptor:
				image.constants.emplace_back(Blua32SignatureDescriptorConstant{bind(readLE32(record + BLUA32_CONSTANT_PAYLOAD_OFFSET))});
				break;
			case Blua32ConstantTag::String:
				image.constants.emplace_back(decodeString(
					bytes,
					header,
					imageAddress,
					readLE32(record + BLUA32_CONSTANT_PAYLOAD_OFFSET)
				));
				break;
			default:
				throw BMSX_RUNTIME_ERROR("BLua32 constant tag is invalid.");
		}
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
