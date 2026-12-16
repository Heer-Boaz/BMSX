#pragma once

#include "rompack/tooling/blua32_image.h"
#include "rompack/tooling/blua32_symbols.h"
#include "spec/blua32/bytecode.h"

#include <optional>
#include <string>
#include <vector>

namespace bmsx {

struct InstructionOperandDebugInfo {
	// 'a', 'b', 'c' or 'd'.
	char field;
	BcMode mode;
	std::string text;
	std::optional<int> registerIndex;
};

struct InstructionDebugInfo {
	u32 pc = 0;
	std::string pcText;
	Bc bc = Bc::MOV;
	std::string opName;
	std::string instructionText;
	std::vector<InstructionOperandDebugInfo> operands;
	Blua32SourceRange sourceRange;
};

// The image function whose bytecode holds pc: functions are in address order.
auto blua32FunctionIndexAtPc(const Blua32ImageLayout& image, u32 pc) -> u32;
auto describeBlua32InstructionAtPc(
	const Blua32ImageLayout& image,
	const Blua32SymbolsImage* symbols,
	u32 pc
) -> InstructionDebugInfo;
std::string formatSourceSnippet(const SourceRange& range, const std::string& source);

} // namespace bmsx
