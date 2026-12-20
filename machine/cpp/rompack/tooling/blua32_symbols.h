#pragma once

#include "rompack/tooling/declaration_kind.h"
#include "rompack/tooling/blua32_image.h"

#include "common/primitives.h"
#include "rompack/tooling/source_range.h"
#include "rompack/tooling/trace_statement.h"
#include "rompack/tooling/word_range.h"

#include <memory>
#include <optional>
#include <span>
#include <string>
#include <vector>

namespace bmsx {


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
	std::optional<std::string> pointerType;
};

// A declaration in the lexical scope tree, owned by the function that declares it.
struct Blua32LexicalDeclarationDebug {
	std::string functionId;
	std::string name;
	LexicalDeclarationKind kind;
	bool isConst;
	Blua32SourceRange definition;
	// Where the name is visible: from after its declaration to the end of its block.
	Blua32SourceRange scope;
	std::optional<std::string> pointerType;
	std::optional<u32> address;
};

struct Blua32StaticDeclarationDebug {
	std::string name;
	Blua32SourceRange definition;
	// Where the name is visible: a type in its whole block, storage from after its declaration.
	Blua32SourceRange scope;
	StaticDeclarationKind kind;
	// Present for storage sections; struct declarations have no runtime location.
	std::optional<u32> address;
	std::optional<std::string> pointerType;
};

struct Blua32StaticScopes {
	std::vector<Blua32StaticDeclarationDebug> declarations;
	std::vector<u32> globals;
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
	std::vector<Blua32SourceRange> debugRanges;
	std::vector<Blua32InlineCallSites> debugInlineCallSiteChains;
	std::vector<u32> debugInlineCallSiteChainIds;
	std::vector<std::vector<Blua32StatementPoint>> statementPointsByFunction;
	std::vector<std::vector<Blua32LocalSlotDebug>> localSlotsByFunction;
	std::vector<Blua32LexicalDeclarationDebug> lexicalDeclarations;
	std::vector<std::vector<u32>> upvalueBindingsByFunction;
};

struct Blua32ModuleFunction {
	std::string path;
	u32 address = 0;
};

struct Blua32SymbolsImage {
	u32 imageAddress = 0;
	std::vector<u32> functionAddresses;
	std::vector<Blua32ModuleFunction> moduleFunctions;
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
