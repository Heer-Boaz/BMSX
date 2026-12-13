#pragma once

#include "machine/cpu/values/table_layout.h"
#include "rompack/tooling/blua32_image.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/machine_strings.h"
#include "spec/blua32/instruction_format.h"
#include "spec/bmsx/memory_map.h"
#include "rompack/format.h"
#include "rompack/manifest.h"

#include <string>
#include <unordered_map>
#include <vector>

namespace bmsx::test {

// The system image sits at its spec place; cart fixtures use the same offset.
constexpr u32 BLUA32_TEST_IMAGE_OFFSET = SYSTEM_BLUA32_IMAGE_OFFSET;
// Suites that generate instructions in main RAM place their code workspace
// in the image's BSS, rather than borrowing the runtime's heap.
constexpr u32 RAM_CODE_FIXTURE_BYTES = 0x10000u;

struct Blua32TestFunction {
	u32 firstWord = 0;
	u32 wordCount = 0;
	u32 numParams = 0;
	u32 maxStack = 1;
	bool isVararg = false;
	bool programEntry = true;
	std::vector<Blua32UpvalueRecord> upvalues{};
	std::optional<std::vector<Blua32EncodedConstant>> constants{};
};

// A TDUP template: positional constants, then keyed (key, value) pairs in
// insertion order; keyedFields sizes the hash part. The encoder links it into
// table storage layout.
struct Blua32TestTableTemplate {
	std::vector<Blua32EncodedConstant> array{};
	std::vector<std::pair<Blua32EncodedConstant, Blua32EncodedConstant>> entries{};
	u32 keyedFields = 0;
};

// A TDUP template in its linked table storage layout, built as the toolchain
// linker builds one (blua32_table_template.ts): the runtime's insertion without
// growth, then the nil markers cleared. A string key with a nil value keeps
// its node.
class LinkedTableTemplate {
public:
	LinkedTableTemplate(u32 arraySize, u32 keyedFields);
	void set(Value key, Value value);
	void finish();
	// The parts as a runtime template; valid while this builder lives.
	TableTemplate view() const;
	u32 byteCount() const;
	void write(u8* record) const;
	static void writeValue(u8* at, Value value);

private:
	i32 home(i32 slot) const;
	bool live(i32 slot) const;
	i32& next(i32 slot);
	i32 insertKey(i32 main, Value key);

	std::vector<Value> m_array;
	std::vector<TableNode> m_nodes;
	i32 m_free;
	u32 m_newIndexAbsent = 1u;
};

struct Blua32TestClosureRelocation {
	u32 wordIndex = 0;
	u32 functionAddress = 0;
};

struct Blua32TestImage {
	std::vector<u8> text;
	std::vector<u8> toolingSymbols;
	std::vector<Blua32TestFunction> functions;
	std::vector<Blua32EncodedConstant> constants;
	std::vector<std::string> globalNames;
	std::vector<std::string> systemGlobalNames;
	std::vector<Blua32TestClosureRelocation> closureRelocations;
	std::vector<Blua32TestTableTemplate> tableTemplates;
	u32 startupFunctionIndex = 0;
	u32 irqFunctionIndex = 0;
	u32 exceptionFunctionIndex = 0;
	u32 textAlignment = INSTRUCTION_BYTES;
};

struct Blua32TestRom {
	std::vector<u8> bytes;
	Blua32BootHeader boot;
	std::vector<u32> functionAddresses;
	u32 textAddress = 0;
	// The String records of the image's directory, by text.
	std::unordered_map<std::string, u32> strings;
};

constexpr auto blua32TestFunctionAddress(RomImageDomain domain, u32 functionIndex) -> u32 {
	if (domain == RomImageDomain::System) return SYSTEM_BLUA32_FUNCTION_TABLE_ADDRESS + functionIndex * BLUA32_FUNCTION_RECORD_SIZE;
	const u32 headerEnd = CART_ROM_BASE + BLUA32_TEST_IMAGE_OFFSET + BLUA32_IMAGE_HEADER_SIZE;
	const u32 table = (headerEnd + BLUA32_FUNCTION_ALIGNMENT - 1u) & ~(BLUA32_FUNCTION_ALIGNMENT - 1u);
	return table + functionIndex * BLUA32_FUNCTION_RECORD_SIZE;
}

// A cart links against `bios`: a text the BIOS holds is its record. Without
// one a cart still names the machine strings at their spec places. Name
// tables list the names the image appends; GETGL operands name bank slots.
auto encodeBlua32TestRom(
	RomImageDomain domain,
	const Blua32TestImage& image, u32 bssByteCount = 0, const Blua32TestRom* bios = nullptr
) -> Blua32TestRom;
auto encodeBlua32TestRom(
	RomImageDomain domain,
	const Blua32TestImage& image,
	const CartManifest& manifest, u32 bssByteCount = 0, const Blua32TestRom* bios = nullptr
) -> Blua32TestRom;

void programBlua32TestResetVector(Blua32TestRom& rom, u32 functionIndex);

auto encodeBlua32TestDataRom() -> std::vector<u8>;
auto encodeBlua32TestDataRom(const CartManifest& manifest) -> std::vector<u8>;

} // namespace bmsx::test
