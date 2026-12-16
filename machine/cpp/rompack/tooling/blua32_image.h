#pragma once

#include "common/primitives.h"
#include "spec/blua32/image_format.h"

#include <optional>
#include <span>
#include <string>
#include <unordered_map>
#include <variant>
#include <vector>

namespace bmsx {

constexpr const char* BLUA32_IMAGE_ID = "__blua32__";

struct Blua32BootHeader {
	u32 imageOffset = 0;
	u32 imageByteCount = 0;
	u32 startupFunctionAddress = 0;
	u32 irqFunctionAddress = 0;
	u32 exceptionFunctionAddress = 0;
};

struct Blua32ImageHeader {
	u32 imageByteCount = 0;
	u32 flags = 0;
	u32 globalNameTableAddress = 0;
	u32 globalNameCount = 0;
	u32 systemGlobalNameTableAddress = 0;
	u32 systemGlobalNameCount = 0;
	u32 stringBucketAddress = 0;
	u32 stringBucketCount = 0;
	u32 rodataAddress = 0;
	u32 rodataByteCount = 0;
	u32 dataLoadAddress = 0;
	u32 dataByteCount = 0;
	u32 dataAddress = 0;
	u32 bssAddress = 0;
	u32 bssByteCount = 0;
	u32 textAddress = 0;
	u32 textByteCount = 0;
	u32 tableTemplateAddress = 0;
	u32 tableTemplateCount = 0;
	u32 moduleTableAddress = 0;
};

struct Blua32UpvalueRecord {
	bool inStack = false;
	u32 index = 0;
	bool immutable = false;
};

struct Blua32FloatConstant { u32 bits; };
// A function value: a builtin by its id, or a function without captures by the
// address of its bc[0] (ValueTag::RomFunction). A ROM table by its static table
// record address (ValueTag::RomTable).
struct Blua32BuiltinConstant { u32 id; };
struct Blua32RomFunctionConstant { u32 address; };
struct Blua32RomTableConstant { u32 address; };
using Blua32EncodedConstant = std::variant<std::monostate, bool, i32, Blua32FloatConstant, std::string,
	Blua32BuiltinConstant, Blua32RomFunctionConstant, Blua32RomTableConstant>;

// A prototype of the image's TEXT.
struct Blua32FunctionRecord {
	// The address of bc[0]: what a function value holds.
	u32 address = 0;
	// Bytes of bytecode, the header word included.
	u32 codeByteCount = 0;
	u32 numParams = 0;
	u32 maxStack = 0;
	bool isVararg = false;
	bool programEntry = false;
	// Collectable constants as their words: a String id, a prototype or a static table record address.
	std::vector<u32> kgc;
	std::vector<Blua32EncodedConstant> kn;
	std::vector<Blua32UpvalueRecord> upvalues;
};

// A TDUP template: positions 1..n, then the key/value pairs of its occupied nodes in node order.
struct Blua32TableTemplate {
	u32 address = 0;
	std::vector<Blua32EncodedConstant> array;
	std::vector<Blua32EncodedConstant> entries;
	u32 hashSize = 0;
};

struct Blua32ImageLayout {
	u32 address = 0;
	std::span<const u8> bytes;
	Blua32ImageHeader header;
	// In address order.
	std::vector<Blua32FunctionRecord> functions;
	std::vector<Blua32TableTemplate> tableTemplates;
	// The image's own String records by id.
	std::unordered_map<u32, std::string> strings;
	// Bank names by slot, those of the image's base first.
	std::vector<std::string> globalNames;
	std::vector<std::string> systemGlobalNames;
	std::span<const u8> rodataBytes;
	std::span<const u8> dataLoadBytes;
	std::span<const u8> textBytes;
};

// The index of the image's function at this address, or -1: a function
// compiled at run time lives in the heap.
auto blua32FunctionIndexAtAddress(const Blua32ImageLayout& image, u32 functionAddress) -> i32;

auto decodeBlua32BootHeader(std::span<const u8> bytes) -> Blua32BootHeader;
// `base` is what the image links against: the system image for a cart,
// nothing for the system image. Its Strings and bank names precede the image's.
auto decodeBlua32RomImage(std::span<const u8> bytes, u32 romBaseAddress, const Blua32ImageLayout* base = nullptr)
	-> std::optional<Blua32ImageLayout>;
auto decodeBlua32Image(std::span<const u8> bytes, u32 imageAddress, const Blua32ImageLayout* base = nullptr) -> Blua32ImageLayout;

} // namespace bmsx
