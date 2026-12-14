#include "machine/cpu/image/image_validation.h"

#include <algorithm>
#include <bit>
#include <cstring>
#include <limits>
#include <string_view>

#include "common/endian.h"
#include "common/hash_fnv.h"
#include "machine/cpu/global_bank.h"
#include "machine/cpu/values/string_pool.h"
#include "spec/blua32/builtin.h"
#include "machine/cpu/values/value.h"
#include "machine/memory/memory.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/machine_strings.h"
#include "spec/blua32/static_table.h"
#include "spec/blua32/table_format.h"
#include "spec/bmsx/cartridge.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx {
namespace {
// Published images are host views of ROM tables in the machine encoding.
static_assert(std::endian::native == std::endian::little);
constexpr u32 ROM_STRING_HEADER = BLUA32_STRING_RECORD_KIND | BLUA32_STRING_RECORD_ROM_FLAG;
constexpr i32 NO_LINK = TABLE_NODE_CHAIN_END;

std::string_view romText(const u8* rom, u32 offset, u32 length) {
	return {reinterpret_cast<const char*>(rom + offset), length};
}

// A checked chain descends, so the walk stops at the first record not above `id`.
bool onChain(const u8* rom, size_t romSize, u32 romBase, u32 buckets, u32 count, u32 id) {
	const u32 offset = id - romBase;
	if ((id & (BLUA32_STRING_RECORD_ALIGNMENT - 1u)) != 0u || id < romBase
		|| romSize < BLUA32_STRING_RECORD_HEADER_SIZE || offset > romSize - BLUA32_STRING_RECORD_HEADER_SIZE) return false;
	const u32 hash = readLE32(rom + offset + BLUA32_STRING_HASH_OFFSET);
	u32 record = readLE32(rom + (buckets - romBase) + 4u * (hash & (count - 1u)));
	while (record > id) record = readLE32(rom + (record - romBase) + BLUA32_STRING_NEXT_OFFSET);
	return record == id;
}
} // namespace

u32 ExecutionImageValidator::validate(const Blua32ExecutionBoot& boot, const GlobalBank& globals,
	const GlobalBank& systemGlobals, bool registered) {
	m_system = boot.executionDomainId == SYSTEM_EXECUTION_DOMAIN_ID;
	const Span<const u8>& rom = m_system ? m_memory.systemRomStorage() : *m_memory.cartridgeController().romStorage();
	m_rom = rom.data();
	m_romSize = rom.size();
	m_romBase = m_system ? SYSTEM_ROM_BASE : CART_ROM_BASE;
	romFunctions.reset();
	templates.clear();
	if (!readHeader(boot.imageAddress)) return CARTRIDGE_FAULT_IMAGE_HEADER;
	if (!checkDirectory()) return CARTRIDGE_FAULT_STRING_DIRECTORY;
	if (!checkNames(globalNameTableAddress, globalNameCount, globals, registered)
		|| !checkNames(systemGlobalNameTableAddress, systemGlobalNameCount, systemGlobals, registered)) {
		return CARTRIDGE_FAULT_GLOBAL_NAME;
	}
	romFunctions = Blua32RomFunctionDirectory::read(m_memory, boot.executionDomainId,
		m_rom + (boot.imageAddress - m_romBase), constantCount, boot.imageAddress, fault);
	if (!romFunctions) return CARTRIDGE_FAULT_FUNCTION_DIRECTORY;
	if (!readTables()) return CARTRIDGE_FAULT_TEMPLATE;
	if (m_moduleTableAddress != 0u && !((m_system || m_moduleTableAddress >= CART_ROM_BASE) && isRomTable(m_moduleTableAddress))) {
		fail(m_moduleTableAddress, "BLua32 module table is not a table record of its image.");
		return CARTRIDGE_FAULT_TEMPLATE;
	}
	if (stringIndexAddress != 0u && !(m_system && isRomTable(stringIndexAddress))) {
		fail(stringIndexAddress, "BLua32 string index is not a table record of the system image.");
		return CARTRIDGE_FAULT_TEMPLATE;
	}
	if (!checkConstants() || !checkLinkedValues(globalNameTableAddress, globalNameCount)
		|| !checkLinkedValues(systemGlobalNameTableAddress, systemGlobalNameCount)) {
		return CARTRIDGE_FAULT_CONSTANT;
	}
	if (!checkTemplates()) return CARTRIDGE_FAULT_TEMPLATE;
	return CARTRIDGE_FAULT_NONE;
}

bool ExecutionImageValidator::fail(u32 address, const char* reason) {
	fault.address = address;
	fault.reason = reason;
	return false;
}

bool ExecutionImageValidator::inRom(u32 address, u64 length) const {
	return address >= m_romBase && length <= m_romSize && address - m_romBase <= m_romSize - length;
}

u32 ExecutionImageValidator::word(u32 address) const { return readLE32(m_rom + (address - m_romBase)); }

bool ExecutionImageValidator::table(u32 address, u32 count, u32 recordSize, u32 alignment) const {
	return count == 0u || ((address & (alignment - 1u)) == 0u && inRom(address, u64(count) * recordSize));
}

bool ExecutionImageValidator::readHeader(u32 address) {
	if (!inRom(address, BLUA32_IMAGE_HEADER_SIZE)) return fail(address, "BLua32 image header is not backed by its ROM.");
	if (word(address + BLUA32_IMAGE_MAGIC_OFFSET) != BLUA32_IMAGE_MAGIC) return fail(address, "BLua32 image magic is invalid.");
	constantTableAddress = word(address + BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET);
	constantCount = word(address + BLUA32_IMAGE_CONSTANT_COUNT_OFFSET);
	globalNameTableAddress = word(address + BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET);
	globalNameCount = word(address + BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET);
	systemGlobalNameTableAddress = word(address + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET);
	systemGlobalNameCount = word(address + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET);
	stringBucketAddress = word(address + BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET);
	stringBucketCount = word(address + BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET);
	m_templateAddress = word(address + BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET);
	m_templateCount = word(address + BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET);
	m_moduleTableAddress = word(address + BLUA32_IMAGE_MODULE_TABLE_ADDRESS_OFFSET);
	stringIndexAddress = word(address + BLUA32_IMAGE_STRING_INDEX_ADDRESS_OFFSET);
	if (!std::has_single_bit(stringBucketCount) || !table(stringBucketAddress, stringBucketCount, 4u, 4u)
		|| !table(constantTableAddress, constantCount, BLUA32_CONSTANT_RECORD_SIZE, BLUA32_CONSTANT_ALIGNMENT)
		|| !table(globalNameTableAddress, globalNameCount, BLUA32_GLOBAL_NAME_RECORD_SIZE, BLUA32_GLOBAL_NAME_ALIGNMENT)
		|| !table(systemGlobalNameTableAddress, systemGlobalNameCount, BLUA32_GLOBAL_NAME_RECORD_SIZE, BLUA32_GLOBAL_NAME_ALIGNMENT)
		|| !table(m_templateAddress, m_templateCount, BLUA32_TABLE_TEMPLATE_HEADER_SIZE, BLUA32_TABLE_TEMPLATE_ALIGNMENT)) {
		return fail(address, "BLua32 image tables are not backed by its ROM.");
	}
	return true;
}

// Every record of every chain: in ROM, below its predecessor, a ROM String
// header, the hash of its bytes, in its hash's bucket and the only record of
// its text in the image and, for a cart, in the system directory.
bool ExecutionImageValidator::checkDirectory() {
	const u32 mask = stringBucketCount - 1u;
	for (u32 bucket = 0; bucket <= mask; ++bucket) {
		const u32 head = word(stringBucketAddress + 4u * bucket);
		u64 previous = std::numeric_limits<u64>::max();
		for (u32 record = head; record != 0u; record = word(record + BLUA32_STRING_NEXT_OFFSET)) {
			if (record >= previous) return fail(record, "BLua32 String chain does not run toward lower addresses.");
			if ((record & (BLUA32_STRING_RECORD_ALIGNMENT - 1u)) != 0u || !inRom(record, BLUA32_STRING_RECORD_HEADER_SIZE)) {
				return fail(record, "BLua32 String record is not backed by its ROM.");
			}
			const u32 length = word(record + BLUA32_STRING_LENGTH_OFFSET), hash = word(record + BLUA32_STRING_HASH_OFFSET);
			const u32 start = record - m_romBase + BLUA32_STRING_RECORD_HEADER_SIZE;
			if (word(record) != ROM_STRING_HEADER || !inRom(record, u64(BLUA32_STRING_RECORD_HEADER_SIZE) + length)
				|| fnv1a32(romText(m_rom, start, length)) != hash || (hash & mask) != bucket) {
				return fail(record, "BLua32 String record is invalid.");
			}
			for (u32 other = head; other != record; other = word(other + BLUA32_STRING_NEXT_OFFSET)) {
				if (word(other + BLUA32_STRING_HASH_OFFSET) == hash && word(other + BLUA32_STRING_LENGTH_OFFSET) == length
					&& std::memcmp(m_rom + (other - m_romBase + BLUA32_STRING_RECORD_HEADER_SIZE), m_rom + start, length) == 0) {
					return fail(record, "BLua32 String directory holds a text twice.");
				}
			}
			if (!m_system && m_strings.lookupRom(0u, hash, romText(m_rom, start, length)) != 0u) {
				return fail(record, "BLua32 String record repeats a system String.");
			}
			previous = record;
		}
	}
	return true;
}

bool ExecutionImageValidator::checkNames(u32 address, u32 count, const GlobalBank& bank, bool registered) {
	m_names.resize(count);
	for (u32 index = 0; index < count; ++index) {
		const u32 at = address + BLUA32_GLOBAL_NAME_RECORD_SIZE * index, id = word(at);
		const u32 flags = word(at + BLUA32_GLOBAL_NAME_FLAGS_OFFSET);
		if (!isImageString(id) || (!registered && bank.find(id))
			|| (flags & ~(BLUA32_GLOBAL_CONST | BLUA32_GLOBAL_LINKED)) != 0u
			|| flags == BLUA32_GLOBAL_LINKED) {
			return fail(at, "BLua32 global name is invalid.");
		}
		m_names[index] = id;
	}
	std::ranges::sort(m_names);
	if (std::ranges::adjacent_find(m_names) != m_names.end()) return fail(address, "BLua32 global name table names a String twice.");
	return true;
}

// A linked name's value is a constant; any other name's is nil.
bool ExecutionImageValidator::checkLinkedValues(u32 address, u32 count) {
	for (u32 index = 0; index < count; ++index) {
		const u32 at = address + BLUA32_GLOBAL_NAME_RECORD_SIZE * index;
		const u32 tag = word(at + BLUA32_GLOBAL_NAME_VALUE_TAG_OFFSET), payload = word(at + BLUA32_GLOBAL_NAME_VALUE_PAYLOAD_OFFSET);
		const bool valid = (word(at + BLUA32_GLOBAL_NAME_FLAGS_OFFSET) & BLUA32_GLOBAL_LINKED) != 0u
			? isValue(tag, payload)
			: tag == static_cast<u32>(ValueTag::Nil) && payload == 0u;
		if (!valid) return fail(at, "BLua32 linked global value is invalid.");
	}
	return true;
}

bool ExecutionImageValidator::checkConstants() {
	for (u32 index = 0; index < constantCount; ++index) {
		const u32 at = constantTableAddress + BLUA32_CONSTANT_RECORD_SIZE * index;
		if (!isValue(word(at + BLUA32_CONSTANT_TAG_OFFSET), word(at + BLUA32_CONSTANT_PAYLOAD_OFFSET))) {
			return fail(at, "BLua32 constant is invalid.");
		}
	}
	return true;
}

// The record bounds, before any value may name a record.
bool ExecutionImageValidator::readTables() {
	tableAddresses.resize(m_templateCount);
	u32 address = m_templateAddress;
	for (u32 index = 0; index < m_templateCount; ++index) {
		if (!inRom(address, BLUA32_TABLE_TEMPLATE_HEADER_SIZE)) return fail(address, "BLua32 table template is not backed by its ROM.");
		const u32 arraySize = word(address + BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET);
		const u32 hashSize = word(address + BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET);
		const i32 free = static_cast<i32>(word(address + BLUA32_TABLE_TEMPLATE_FREE_OFFSET));
		const u64 bytes = blua32TableTemplateBytes(arraySize, hashSize);
		if (arraySize > MAIN_RAM_SIZE / VALUE_BYTES || hashSize > MAIN_RAM_SIZE / HASH_NODE_BYTES
			|| (hashSize != 0u && (hashSize < 2u || !std::has_single_bit(hashSize)))
			|| free < NO_LINK || free >= static_cast<i32>(hashSize) || !inRom(address, bytes)) {
			return fail(address, "BLua32 table template is invalid.");
		}
		tableAddresses[index] = address;
		address += static_cast<u32>(bytes);
	}
	return true;
}

// A template is a table storage image that the runtime could have built:
// valid values, canonical distinct keys outside the array part, acyclic
// chains without merges, every key reachable from its main node, and the
// border that `#` gives it. A copy's __newindex absence byte follows from
// the live keys.
bool ExecutionImageValidator::checkTemplates() {
	templates.reserve(m_templateCount);
	for (const u32 address : tableAddresses) {
		const u32 arraySize = word(address + BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET);
		const u32 hashSize = word(address + BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET);
		const i32 free = static_cast<i32>(word(address + BLUA32_TABLE_TEMPLATE_FREE_OFFSET));
		const u32 array = address + BLUA32_TABLE_TEMPLATE_HEADER_SIZE, nodes = array + BLUA32_TABLE_TEMPLATE_VALUE_SIZE * arraySize;
		for (u32 slot = 0; slot < arraySize; ++slot) {
			const u32 at = array + BLUA32_TABLE_TEMPLATE_VALUE_SIZE * slot;
			if (!isValue(word(at + BLUA32_CONSTANT_TAG_OFFSET), word(at + BLUA32_CONSTANT_PAYLOAD_OFFSET))) {
				return fail(address, "BLua32 table template value is invalid.");
			}
		}
		const int newIndexAbsent = checkNodes(nodes, arraySize, hashSize);
		if (newIndexAbsent < 0) return fail(address, "BLua32 table template node is invalid.");
		const TableTemplate result{
			reinterpret_cast<const Value*>(m_rom + (array - m_romBase)),
			reinterpret_cast<const TableNode*>(m_rom + (nodes - m_romBase)),
			arraySize, hashSize, free, static_cast<u8>(newIndexAbsent),
		};
		if (word(address + BLUA32_TABLE_TEMPLATE_BORDER_OFFSET) != staticTableBorder(result.array, arraySize, result.nodes, hashSize)) {
			return fail(address, "BLua32 table template border is invalid.");
		}
		templates.push_back(result);
	}
	return true;
}

// The __newindex absence byte the nodes imply, or -1 for an invalid node.
int ExecutionImageValidator::checkNodes(u32 nodes, u32 arraySize, u32 hashSize) {
	if (hashSize == 0u) return 1;
	const i32 mask = static_cast<i32>(hashSize - 1u);
	m_link.assign(hashSize, NO_LINK);
	m_path.assign(hashSize, 0);
	m_depth.assign(hashSize, 0);
	m_linked.assign(hashSize, 0u);
	m_keys.clear();
	int absent = 1;
	for (u32 node = 0; node < hashSize; ++node) {
		const u32 at = nodes + HASH_NODE_BYTES * node;
		const u32 keyTag = word(at + static_cast<u32>(HashNodeField::KeyTag)), keyWord = word(at + static_cast<u32>(HashNodeField::KeyWord));
		const u32 valueTag = word(at + static_cast<u32>(HashNodeField::ValueTag)), valueWord = word(at + static_cast<u32>(HashNodeField::ValueWord));
		const i32 next = static_cast<i32>(word(at + static_cast<u32>(HashNodeField::Link)));
		if (next < NO_LINK || next > mask || next == static_cast<i32>(node)) return -1;
		if (next != NO_LINK && m_linked[static_cast<u32>(next)]++ != 0u) return -1;
		m_link[node] = next;
		if (keyTag == static_cast<u32>(ValueTag::Nil)) {
			if (keyWord != 0u || valueTag != static_cast<u32>(ValueTag::Nil) || valueWord != 0u || next != NO_LINK) return -1;
			continue;
		}
		if (!isValue(keyTag, keyWord) || !isValue(valueTag, valueWord)) return -1;
		const Value key = valueFromTag(static_cast<ValueTag>(keyTag), keyWord);
		if (canonicalTableKey(key) != key || valueIsNaN(key)
			|| (keyTag == static_cast<u32>(ValueTag::Integer) && keyWord - 1u < arraySize)) return -1;
		m_keys.push_back(key);
		if (keyTag == static_cast<u32>(ValueTag::String) && keyWord == NEW_INDEX_KEY && valueTag != static_cast<u32>(ValueTag::Nil)) absent = 0;
	}
	// Without merges the links are disjoint paths: number each from its head.
	u32 reached = 0;
	for (u32 head = 0; head < hashSize; ++head) {
		if (m_linked[head] != 0u) continue;
		i32 d = 0;
		for (i32 node = static_cast<i32>(head); node != NO_LINK; node = m_link[static_cast<u32>(node)], ++d) {
			m_path[static_cast<u32>(node)] = static_cast<i32>(head) + 1;
			m_depth[static_cast<u32>(node)] = d;
			++reached;
		}
	}
	if (reached != hashSize) return -1;
	for (u32 node = 0; node < hashSize; ++node) {
		const u32 at = nodes + HASH_NODE_BYTES * node, keyTag = word(at + static_cast<u32>(HashNodeField::KeyTag));
		if (keyTag == static_cast<u32>(ValueTag::Nil)) continue;
		const u32 main = hashCanonicalTableKey(valueFromTag(static_cast<ValueTag>(keyTag),
			word(at + static_cast<u32>(HashNodeField::KeyWord)))) & static_cast<u32>(mask);
		if (m_path[main] != m_path[node] || m_depth[main] > m_depth[node]) return -1;
	}
	std::ranges::sort(m_keys);
	if (std::ranges::adjacent_find(m_keys) != m_keys.end()) return -1;
	return absent;
}

bool ExecutionImageValidator::isValue(u32 tag, u32 payload) const {
	// Nil, False and True carry no payload; Integer and Float any bits.
	if (tag <= static_cast<u32>(ValueTag::True)) return payload == 0u;
	if (tag <= static_cast<u32>(ValueTag::Float)) return true;
	switch (static_cast<ValueTag>(tag)) {
		case ValueTag::String: return isImageString(payload);
		case ValueTag::BuiltinFunction: return payload < BUILTIN_FUNCTION_COUNT;
		// A function value the machine would make: a record without captures
		// (CPU::executeClosure) of this image's directory or, for a cart, of
		// the system directory.
		case ValueTag::RomFunction: {
			const auto* record = (m_system || payload >= CART_ROM_BASE ? &*romFunctions : systemRomFunctions)->findRecord(payload);
			return record && readLE32(record + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET) == 0u;
		}
		case ValueTag::RomTable: return isRomTable(payload);
		default: return false;
	}
}

// A static table record of this image or, for a cart, of the system image.
bool ExecutionImageValidator::isRomTable(u32 record) const {
	const auto& addresses = m_system || record >= CART_ROM_BASE ? tableAddresses : systemTableAddresses;
	return std::ranges::binary_search(addresses, record);
}

// A String of this image's directory or of the system directory. A system
// image names no cart String; no image names a RAM String.
bool ExecutionImageValidator::isImageString(u32 id) const {
	if (m_system) return id < RAM_BASE && onChain(m_rom, m_romSize, m_romBase, stringBucketAddress, stringBucketCount, id);
	if (id < RAM_BASE) {
		const Span<const u8>& system = m_memory.systemRomStorage();
		return onChain(system.data(), system.size(), SYSTEM_ROM_BASE,
			m_strings.romDirectoryAddress(0u), m_strings.romDirectoryCount(0u), id);
	}
	return onChain(m_rom, m_romSize, m_romBase, stringBucketAddress, stringBucketCount, id);
}

} // namespace bmsx
