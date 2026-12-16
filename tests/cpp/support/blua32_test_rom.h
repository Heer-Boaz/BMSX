#pragma once

#include "machine/cpu/values/table_layout.h"
#include "rompack/tooling/blua32_image.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/machine_strings.h"
#include "spec/blua32/instruction_format.h"
#include "spec/bmsx/memory_map.h"
#include "rompack/format.h"
#include "rompack/manifest.h"

#include <optional>
#include <string>
#include <unordered_map>
#include <variant>
#include <vector>

namespace bmsx::test {

// The system image sits at its spec place; cart fixtures use the same offset.
constexpr u32 BLUA32_TEST_IMAGE_OFFSET = SYSTEM_BLUA32_IMAGE_OFFSET;

// A collectable constant: a String, a child prototype (FNEW) or a template (TDUP).
struct Blua32TestProto { u32 functionIndex = 0; };
struct Blua32TestTemplate { u32 templateIndex = 0; };
using Blua32TestKgc = std::variant<std::string, Blua32TestProto, Blua32TestTemplate>;

// A function body in the image's text. The prototype header word (FUNCF or
// FUNCV) is not part of it: the encoder puts it in front of the body.
struct Blua32TestFunction {
	u32 firstWord = 0;
	u32 wordCount = 0;
	u32 numParams = 0;
	u32 maxStack = 1;
	bool isVararg = false;
	bool programEntry = true;
	std::vector<Blua32UpvalueRecord> upvalues{};
	// Default: every String of the image's constants, in order.
	std::optional<std::vector<Blua32TestKgc>> kgc{};
	// Default: every other constant of the image, in order.
	std::optional<std::vector<Blua32EncodedConstant>> kn{};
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
};

// An FNEW word of the text: its D becomes the child prototype, appended to
// the owning function's collectable constants.
struct Blua32TestClosureRelocation {
	u32 wordIndex = 0;
	u32 functionIndex = 0;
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
};

struct Blua32TestRom {
	std::vector<u8> bytes;
	Blua32BootHeader boot;
	// What a function value holds: the address of each function's header word.
	std::vector<u32> functionAddresses;
	std::vector<u32> templateAddresses;
	u32 textAddress = 0;
	// The String records of the image's directory, by text.
	std::unordered_map<std::string, u32> strings;

	// The address of word `word` of a function's body, behind its header word.
	auto bodyPc(u32 functionIndex, u32 word = 0) const -> u32 {
		return functionAddresses[functionIndex] + (1u + word) * INSTRUCTION_BYTES;
	}
};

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
