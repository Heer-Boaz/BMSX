#pragma once

#include <optional>
#include <vector>

#include "common/primitives.h"
#include "machine/cpu/image/execution_image.h"
#include "machine/cpu/values/table_layout.h"
#include "machine/execution_address_space.h"

namespace bmsx {

class GlobalBank;
class Memory;
class StringPool;

/**
 * Reset checks an execution image once, before any of its tables is used:
 * afterwards the string pool, the banks and the interpreter read them without
 * a check. The checks run in the order of the cartridge fault codes; the first
 * failure names its code and the ROM address of the failing record. A
 * validated image's tables are published as views of its ROM.
 */
class ExecutionImageValidator {
public:
	ExecutionImageValidator(Memory& memory, StringPool& strings) : m_memory(memory), m_strings(strings) {}

	// `registered` is a restore: the image's names are already in the banks
	// and its directory in the string pool, as the saved RAM holds them.
	u32 validate(const Blua32ExecutionBoot& boot, const GlobalBank& globals, const GlobalBank& systemGlobals, bool registered);
	// The validated image's ROM words from `address` on, in host order.
	const u32* romWords(u32 address) const { return reinterpret_cast<const u32*>(m_rom + (address - m_romBase)); }
	// The validated image's ROM, from its base on.
	const u8* rom() const { return m_rom; }

	ExecutionImageFault fault{};
	u32 constantTableAddress = 0, constantCount = 0;
	u32 globalNameTableAddress = 0, globalNameCount = 0;
	u32 systemGlobalNameTableAddress = 0, systemGlobalNameCount = 0;
	u32 stringBucketAddress = 0, stringBucketCount = 0;
	// The system image's string index record, or 0.
	u32 stringIndexAddress = 0;
	std::optional<Blua32RomFunctionDirectory> romFunctions;
	// The published system image's directory: a cart constant may name its functions.
	const Blua32RomFunctionDirectory* systemRomFunctions = nullptr;
	std::vector<TableTemplate> templates;
	// Every static table record of the image, ascending: what a RomTable value may name.
	std::vector<u32> tableAddresses;
	// The published system image's records: a cart RomTable may name them.
	std::vector<u32> systemTableAddresses;

private:
	bool fail(u32 address, const char* reason);
	bool inRom(u32 address, u64 length) const;
	u32 word(u32 address) const;
	bool table(u32 address, u32 count, u32 recordSize, u32 alignment) const;
	bool readHeader(u32 address);
	bool checkDirectory();
	bool checkNames(u32 address, u32 count, const GlobalBank& bank, bool registered);
	bool checkConstants();
	bool checkLinkedValues(u32 address, u32 count);
	bool readTables();
	bool checkTemplates();
	bool checkNodes(u32 nodes, u32 arraySize, u32 hashSize);
	bool isValue(u32 tag, u32 payload) const;
	bool isRomTable(u32 record) const;
	bool isImageString(u32 id) const;

	Memory& m_memory;
	StringPool& m_strings;
	const u8* m_rom = nullptr;
	size_t m_romSize = 0;
	u32 m_romBase = 0;
	bool m_system = true;
	u32 m_templateAddress = 0, m_templateCount = 0, m_moduleTableAddress = 0;
	// Scratch of the node and name checks, kept across images.
	std::vector<i32> m_link, m_path, m_depth;
	std::vector<u8> m_linked;
	std::vector<Value> m_keys;
	std::vector<u32> m_names;
};

} // namespace bmsx
