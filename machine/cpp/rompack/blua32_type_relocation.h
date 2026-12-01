#pragma once

#include "common/endian.h"
#include "common/primitives.h"
#include "spec/blua32/execution_domain.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/type_format.h"
#include "spec/bmsx/memory_map.h"
#include "spec/bmsx/rom_header.h"

#include <span>

namespace bmsx {

struct RelocatedBlua32Bytes {
	std::span<const u8> bytes;
	std::shared_ptr<const std::vector<u8>> storage;
};

namespace blua32_type_relocation {

// Current-format address words only; ordinary payloads and System identities stay exact.
inline std::vector<std::pair<size_t, u32>> relocations(std::span<const u8> bytes, u32 imageAddress, ExecutionDomainId domain) {
	if (bytes.size() < BLUA32_IMAGE_HEADER_SIZE || readLE32(bytes.data()) != BLUA32_IMAGE_MAGIC
		|| readLE32(bytes.data() + BLUA32_IMAGE_BYTE_COUNT_OFFSET) != bytes.size())
		throw BMSX_RUNTIME_ERROR("BLua32 type relocation requires a complete current image.");
	if (domain == SYSTEM_EXECUTION_DOMAIN_ID) return {};
	if (imageAddress < CART_ROM_BASE) throw BMSX_RUNTIME_ERROR("Cartridge type relocation requires a cartridge image address.");
	if (readLE32(bytes.data() + BLUA32_IMAGE_SIGNATURE_COUNT_OFFSET) != 0
		|| readLE32(bytes.data() + BLUA32_IMAGE_SIGNATURE_DIRECTORY_ADDRESS_OFFSET) != 0)
		throw BMSX_RUNTIME_ERROR("Signature relocation is not active in R1.");
	std::vector<std::pair<size_t, u32>> result;
	const auto word = [&](size_t offset) { return readLE32(bytes.data() + offset); };
	const auto at = [&](u32 pointer, u64 count, u32 alignment = 4) -> size_t {
		const u32 address = pointer & 0x3fffffffu;
		if ((pointer & CART_READ_QUALIFIER) == 0 || (address & (alignment - 1)) != 0 || address < imageAddress
			|| address - imageAddress > bytes.size() || count > bytes.size() - (address - imageAddress))
			throw BMSX_RUNTIME_ERROR("BLua32 type relocation leaves its owning image.");
		return address - imageAddress;
	};
	const auto patch = [&](size_t offset, u64 count = 0, u32 alignment = 4) {
		const u32 pointer = word(offset);
		at(pointer, count, alignment);
		const u32 relocated = (pointer & 0x3fffffffu) | CART_READ_QUALIFIER | (domain == 1 ? 0x80000000u : 0u);
		if (relocated != pointer) result.emplace_back(offset, relocated);
		return pointer;
	};
	const auto table = [&](size_t offset, u32 count, u32 stride) -> size_t {
		if (count == 0) {
			if (word(offset) != 0) throw BMSX_RUNTIME_ERROR("Empty BLua32 type table has an address.");
			return 0;
		}
		const u64 extent = static_cast<u64>(count) * stride;
		return at(patch(offset, extent), extent);
	};
	const u32 manifestBytes = word(BLUA32_IMAGE_CONTRACT_MANIFEST_BYTE_COUNT_OFFSET);
	if (manifestBytes < 4) throw BMSX_RUNTIME_ERROR("BLua32 image has no complete contract manifest.");
	patch(BLUA32_IMAGE_CONTRACT_MANIFEST_ADDRESS_OFFSET, manifestBytes);
	const u32 count = word(BLUA32_IMAGE_TYPE_COUNT_OFFSET);
	const size_t directory = table(BLUA32_IMAGE_TYPE_DIRECTORY_ADDRESS_OFFSET, count, 4);
	const auto typeRef = [&](size_t offset) {
		const size_t ref = at(patch(offset, BLUA32_TYPE_REF_SIZE), BLUA32_TYPE_REF_SIZE);
		const u32 kind = word(ref) & ~BLUA32_TYPE_NULLABLE, detail = word(ref + 4);
		if (kind == static_cast<u32>(Blua32TypeRefKind::Record) || kind == static_cast<u32>(Blua32TypeRefKind::Array) || kind == static_cast<u32>(Blua32TypeRefKind::Struct)) {
			if (detail == 0 || (detail & 7) != 0) throw BMSX_RUNTIME_ERROR("Invalid nominal TypeRef during relocation.");
			if (detail >= SYSTEM_ROM_SIZE) patch(ref + 4, BLUA32_TYPE_DESCRIPTOR_SIZE, 8);
		} else if (detail != 0) throw BMSX_RUNTIME_ERROR("Primitive TypeRef has an address.");
	};
	for (u32 index = 0; index < count; ++index) {
		const size_t descriptor = at(patch(directory + index * 4ull, BLUA32_TYPE_DESCRIPTOR_SIZE, 8), BLUA32_TYPE_DESCRIPTOR_SIZE, 8);
		const u32 kind = word(descriptor);
		if (kind != 1 && kind != 2 && kind != 5) throw BMSX_RUNTIME_ERROR("Unsupported managed descriptor during relocation.");
		table(descriptor + 20, word(descriptor + 16), 8);
		patch(descriptor + 24, 16, 8);
		const u32 fieldCount = word(descriptor + 28);
		const size_t fields = table(descriptor + 32, fieldCount, BLUA32_TYPE_FIELD_SIZE);
		if (kind == 2) {
			if (fieldCount != 0) throw BMSX_RUNTIME_ERROR("BLua32 array descriptor has fields.");
			typeRef(descriptor + 36);
		} else if (word(descriptor + 36) != 0) throw BMSX_RUNTIME_ERROR("Non-array BLua32 descriptor has element metadata.");
		if (word(descriptor + 40) != 0 || word(descriptor + 44) != 0)
			throw BMSX_RUNTIME_ERROR("Unsupported managed descriptor metadata.");
		for (u32 field = 0; field < fieldCount; ++field) {
			const size_t record = fields + field * static_cast<size_t>(BLUA32_TYPE_FIELD_SIZE);
			patch(record, 16, 8);
			typeRef(record + 4);
		}
	}
	const u32 constantAddress = word(BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET), constantCount = word(BLUA32_IMAGE_CONSTANT_COUNT_OFFSET);
	if (constantAddress < imageAddress || constantAddress - imageAddress > bytes.size()
		|| static_cast<u64>(constantCount) * BLUA32_CONSTANT_RECORD_SIZE > bytes.size() - (constantAddress - imageAddress))
		throw BMSX_RUNTIME_ERROR("BLua32 constant table is outside its image.");
	for (u32 index = 0; index < constantCount; ++index) {
		const size_t record = constantAddress - imageAddress + index * static_cast<size_t>(BLUA32_CONSTANT_RECORD_SIZE);
		if (word(record + BLUA32_CONSTANT_TAG_OFFSET) != static_cast<u32>(Blua32ConstantTag::TypeDescriptor)) continue;
		const u32 pointer = word(record + BLUA32_CONSTANT_PAYLOAD_OFFSET);
		if (pointer == 0 || (pointer & 7) != 0) throw BMSX_RUNTIME_ERROR("Invalid TypeId constant during relocation.");
		if (pointer >= SYSTEM_ROM_SIZE) patch(record + BLUA32_CONSTANT_PAYLOAD_OFFSET, BLUA32_TYPE_DESCRIPTOR_SIZE, 8);
	}
	return result;
}

inline RelocatedBlua32Bytes apply(std::span<const u8> bytes, size_t base, const std::vector<std::pair<size_t, u32>>& patches) {
	if (patches.empty()) return {bytes, {}};
	auto storage = std::make_shared<std::vector<u8>>(bytes.begin(), bytes.end());
	for (const auto& [offset, value] : patches) writeLE32(storage->data() + base + offset, value);
	return {*storage, std::move(storage)};
}
} // namespace blua32_type_relocation

inline RelocatedBlua32Bytes relocateBlua32ImageTypeReferences(std::span<const u8> bytes, u32 imageAddress, ExecutionDomainId domain) {
	return blua32_type_relocation::apply(bytes, 0, blua32_type_relocation::relocations(bytes, imageAddress, domain));
}

inline RelocatedBlua32Bytes relocateBlua32RomTypeReferences(std::span<const u8> rom, ExecutionDomainId domain) {
	const u32 offset = readLE32(rom.data() + BMSX_ROM_HEADER_BLUA32_IMAGE_OFFSET);
	const u32 count = readLE32(rom.data() + BMSX_ROM_HEADER_BLUA32_IMAGE_BYTE_COUNT_OFFSET);
	if (offset == 0 && count == 0) return {rom, {}};
	if (offset == 0 || count < BLUA32_IMAGE_HEADER_SIZE || count > rom.size() || offset > rom.size() - count)
		throw BMSX_RUNTIME_ERROR("BLua32 ROM image extent is invalid.");
	const u32 address = (domain == SYSTEM_EXECUTION_DOMAIN_ID ? 0 : CART_ROM_BASE) + offset;
	return blua32_type_relocation::apply(rom, offset, blua32_type_relocation::relocations(rom.subspan(offset, count), address, domain));
}

} // namespace bmsx
