#pragma once
#include "spec/blua32/debug_value.h"
#include "spec/blua32/type_format.h"

#include "rompack/tooling/declaration_kind.h"
#include "rompack/tooling/blua32_image.h"

#include "common/primitives.h"
#include "rompack/tooling/source_range.h"
#include "rompack/tooling/trace_statement.h"
#include "rompack/tooling/word_range.h"
#include "spec/blua32/opcode.h"

#include <memory>
#include <optional>
#include <span>
#include <string>
#include <unordered_map>
#include <vector>

namespace bmsx {

constexpr const char* BLUA32_SYMBOLS_IMAGE_ID = "__blua32_symbols__";

using Blua32SourceRange = std::shared_ptr<const SourceRange>;
using Blua32WordRanges = std::shared_ptr<const std::vector<ProgramWordRange>>;

struct Blua32InlineCallSite {
	std::string calleeFunctionId;
	Blua32SourceRange callRange;
};

using Blua32InlineCallSites = std::shared_ptr<const std::vector<Blua32InlineCallSite>>;

struct Blua32LocalSlotDebug {
	// Formal position, including implicit receiver; independent of the register.
	i32 argumentIndex = -1;
	std::string name;
	bool isConst;
	i32 registerIndex = 0;
	Blua32SourceRange definition;
	Blua32SourceRange scope;
	Blua32InlineCallSites inlineCallSites;
	Blua32WordRanges liveWordRanges;
	Blua32DebugValueRanges valueLocations;
	std::optional<Blua32TypeRefKind> scalarType;
};

struct Blua32OuterBindingDebug {
	u32 declarationIndex;
	std::optional<Blua32UpvalueRecord> location;
	Blua32InlineCallSites inlineCallSites;
	Blua32WordRanges liveWordRanges;
	Blua32DebugValueRanges valueLocations;
};

struct Blua32LexicalDeclarationDebug {
	std::string functionId;
	std::string name;
	LexicalDeclarationKind kind;
	bool isConst;
	Blua32SourceRange definition;
	std::optional<Blua32TypeRefKind> scalarType;
};

struct Blua32StaticDeclarationDebug {
	std::string name;
	Blua32SourceRange definition;
	StaticDeclarationKind kind;
	// Present for storage sections; struct declarations have no runtime location.
	std::optional<u32> address;
};

struct Blua32StaticBindingDebug {
	u32 declarationIndex;
	u32 inlineDepth;
	Blua32WordRanges visibleWordRanges;
};

struct Blua32StaticScopes {
	std::vector<Blua32StaticDeclarationDebug> declarations;
	std::vector<u32> globals;
	std::vector<std::vector<Blua32StaticBindingDebug>> bindingsByFunction;
};

using Blua32RegisterList = std::shared_ptr<const std::vector<i32>>;

struct Blua32ResumePoint {
	i32 wordOffset = 0;
	Blua32SourceRange range;
	OpCode op = OpCode::WIDE;
	Blua32RegisterList liveRegisters;
	Blua32RegisterList uses;
	Blua32RegisterList defs;
	Blua32InlineCallSites inlineCallSites;
	std::optional<std::string> resumeId;
};

struct Blua32SoftwareBiosTarget {
	std::string path;
	std::string exportPathKey;
	u32 width;
};

struct Blua32SoftwareCallDebug {
	u32 startWordOffset;
	u32 wordOffset;
	u32 continuationWordOffset;
	u32 endWordOffset;
	u32 baseDelta;
	std::vector<u32> targetFunctions;
	std::vector<u32> liveAfter;
	Blua32WordRanges targetLiveWordRanges;
	std::optional<Blua32SoftwareBiosTarget> biosTarget;
};

struct Blua32SoftwareLinkSlotDebug {
	u32 wordOffset;
	u32 slot;
};

struct Blua32SoftwareTailJumpDebug {
	u32 wordOffset;
	u32 targetFunction;
};

struct Blua32SoftwareFrameDebug {
	bool entry;
	std::vector<Blua32SoftwareCallDebug> calls;
	std::vector<Blua32SoftwareLinkSlotDebug> linkSlots;
	std::vector<Blua32SoftwareTailJumpDebug> tailJumps;
};

struct Blua32StatementPoint {
	i32 wordOffset = 0;
	Blua32SourceRange range;
	Blua32InlineCallSites inlineCallSites;
};

struct Blua32DebugMetadata {
	u32 optLevel = 0;
	Blua32StaticScopes staticScopes;
	TraceStatementSelection traceStatements = std::string("erase");
	std::vector<std::string> preloadModules;
	std::vector<std::string> compiledModulePaths;
	std::vector<std::string> functionIds;
	std::vector<std::string> functionDisplayNames;
	std::vector<Blua32SourceRange> functionDefinitions;
	std::vector<std::string> globalNames;
	std::vector<std::string> systemGlobalNames;
	std::unordered_map<std::string, std::string> staticFunctionIdBySlot;
	std::vector<Blua32SourceRange> debugRanges;
	std::vector<Blua32InlineCallSites> debugInlineCallSiteChains;
	std::vector<u32> debugInlineCallSiteChainIds;
	std::vector<std::vector<Blua32StatementPoint>> statementPointsByFunction;
	std::vector<std::vector<Blua32ResumePoint>> resumePointsByFunction;
	std::vector<std::optional<Blua32SoftwareFrameDebug>> softwareFramesByFunction;
	std::vector<std::vector<Blua32LocalSlotDebug>> localSlotsByFunction;
	std::vector<std::vector<Blua32OuterBindingDebug>> outerBindingsByFunction;
	std::vector<Blua32LexicalDeclarationDebug> lexicalDeclarations;
	std::vector<std::vector<u32>> upvalueBindingsByFunction;
};

struct Blua32StaticLayoutToken {
	u32 lo = 0;
	u32 hi = 0;
};

struct Blua32ModuleFunction {
	std::string path;
	u32 address = 0;
};

struct Blua32InitParticipant {
	std::string functionId;
	std::string slotName;
	bool system = false;
};

struct Blua32SystemSourceRole {
	std::string path;
	std::string exportPathKey;
};

struct Blua32SoftwareExport : Blua32SystemSourceRole {
	std::optional<u32> softwareResults;
	std::optional<std::string> softwareLinkSymbol;
};

struct Blua32ManagedSourceEntry {
	std::string symbol;
	std::string path;
	bool callable = false;
	bool hardware = false;
	std::optional<std::string> activationRecord;
};

struct Blua32SystemBuildRecipe {
	std::optional<std::string> resetModule;
	std::optional<std::string> irqModule;
	std::optional<std::string> exceptionModule;
	std::optional<Blua32SystemSourceRole> preparedEntry;
	std::optional<Blua32SystemSourceRole> userIrqEntry;
	std::optional<Blua32SystemSourceRole> exceptionBridge;
	std::vector<Blua32ManagedSourceEntry> managedEntries;
	std::vector<Blua32SoftwareExport> biosExports;
};

struct Blua32SymbolsImage {
	u32 imageAddress = 0;
	std::vector<u32> functionAddresses;
	std::vector<Blua32ModuleFunction> moduleFunctions;
	std::vector<Blua32InitParticipant> initParticipants;
	Blua32StaticLayoutToken staticLayoutToken;
	std::optional<Blua32SystemBuildRecipe> systemRecipe;
	Blua32DebugMetadata metadata;
};

auto decodeBlua32SymbolsImage(std::span<const u8> bytes) -> Blua32SymbolsImage;
auto encodeBlua32SymbolsImage(const Blua32SymbolsImage& symbols) -> std::vector<u8>;
auto blua32SlotLiveAtPc(std::span<const ProgramWordRange> ranges, u32 codeAddress, u32 pc) -> bool;
auto blua32SourceRangeAtPc(
	const Blua32SymbolsImage& symbols,
	u32 textAddress,
	u32 pc
) -> const Blua32SourceRange&;
auto blua32InlineCallSitesAtPc(
	const Blua32SymbolsImage& symbols,
	u32 textAddress,
	u32 pc
) -> std::span<const Blua32InlineCallSite>;
auto blua32FunctionDisplayNameById(
	const Blua32SymbolsImage& symbols,
	const std::string& functionId
) -> const std::string&;

} // namespace bmsx
