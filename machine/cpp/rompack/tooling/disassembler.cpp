#include "rompack/tooling/disassembler.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/instruction_format.h"
#include "rompack/tooling/opcode_metadata.h"
#include "rompack/tooling/source_text.h"
#include "common/number_format.h"
#include "common/float32.h"

#include <algorithm>
#include <cctype>
#include <cstdint>
#include <iomanip>
#include <span>
#include <sstream>
#include <string_view>
#include <utility>
#include <variant>

namespace bmsx {

namespace {

// One word in the operand model of bytecode.h: C is D's low byte, B its high byte.
struct DecodedInstruction {
	u32 pc;
	Bc bc;
	u32 a, b, c, d;
};

int hexWidth(u32 value) {
	int width = 1;
	u32 current = value;
	while (current >= 16U) {
		current >>= 4U;
		width += 1;
	}
	return width;
}

std::string formatPcHex(u32 pc, int width) {
	std::ostringstream out;
	out << std::uppercase << std::hex << std::setfill('0') << std::setw(width) << pc << 'h';
	return out.str();
}

void appendConstant(std::ostringstream& text, const Blua32EncodedConstant& value) {
	if (std::holds_alternative<std::monostate>(value)) {
		text << "nil";
	} else if (const bool* boolean = std::get_if<bool>(&value)) {
		text << (*boolean ? "true" : "false");
	} else if (const i32* number = std::get_if<i32>(&value)) {
		text << formatInteger(*number);
	} else if (const auto* number = std::get_if<Blua32FloatConstant>(&value)) {
		text << formatFloatBits(number->bits);
	} else if (const auto* builtin = std::get_if<Blua32BuiltinConstant>(&value)) {
		text << "builtin#" << builtin->id;
	} else if (const auto* function = std::get_if<Blua32RomFunctionConstant>(&value)) {
		text << "function@" << std::hex << std::setw(8) << std::setfill('0') << function->address << std::dec;
	} else if (const auto* table = std::get_if<Blua32RomTableConstant>(&value)) {
		text << "table@" << std::hex << std::setw(8) << std::setfill('0') << table->address << std::dec;
	} else {
		text << std::quoted(std::get<std::string>(value));
	}
}

std::string formatSignedOffset(int value, int width) {
	const char sign = value < 0 ? '-' : '+';
	const int absValue = value < 0 ? -value : value;
	return std::string(1, sign) + formatPcHex(absValue, width);
}

std::string formatJumpTarget(u32 pc, u32 target, int pcWidth) {
	const int offset = static_cast<i32>(target - (pc + INSTRUCTION_BYTES));
	return formatSignedOffset(offset, pcWidth) + " -> " + formatPcHex(target, pcWidth);
}

DecodedInstruction decodeInstructionAtPc(const Blua32ImageLayout& image, u32 pc) {
	if ((pc % INSTRUCTION_BYTES) != 0u) throw BMSX_RUNTIME_ERROR("Instruction PC is not aligned.");
	const u32 word = readInstructionWord(image.textBytes, static_cast<int>((pc - image.header.textAddress) / INSTRUCTION_BYTES));
	return {pc, static_cast<Bc>(instructionOp(word)), instructionA(word), instructionB(word), instructionC(word), instructionD(word)};
}

constexpr const char* PRIMITIVES[] = {"nil", "false", "true"};

InstructionOperandDebugInfo describeOperand(
	char field,
	BcMode mode,
	u32 value,
	const DecodedInstruction& decoded,
	const Blua32ImageLayout& image,
	const Blua32SymbolsImage* symbols,
	const Blua32FunctionRecord& fn,
	int pcWidth
) {
	std::ostringstream text;
	switch (mode) {
		case BcMode::dst: case BcMode::var: case BcMode::base: case BcMode::rbase:
			return {field, mode, "r" + std::to_string(value), static_cast<int>(value)};
		case BcMode::uv: text << 'u' << value; break;
		case BcMode::lits: text << instructionSD(value << 16); break;
		case BcMode::pri: text << PRIMITIVES[value]; break;
		case BcMode::num:
			text << "kn" << value << '(';
			appendConstant(text, fn.kn[value]);
			text << ')';
			break;
		case BcMode::str: {
			text << "kgc" << value << '(';
			const auto own = image.strings.find(fn.kgc[value]);
			if (own != image.strings.end()) text << std::quoted(own->second);
			else text << "\"string@" << std::hex << fn.kgc[value] << std::dec << '"';
			text << ')';
			break;
		}
		case BcMode::tab: {
			const auto tableTemplate = std::find_if(image.tableTemplates.begin(), image.tableTemplates.end(),
				[&](const Blua32TableTemplate& candidate) { return candidate.address == fn.kgc[value]; });
			text << "template{";
			const char* separator = "";
			for (const Blua32EncodedConstant& element : tableTemplate->array) {
				text << std::exchange(separator, ", ");
				appendConstant(text, element);
			}
			for (size_t index = 0; index < tableTemplate->entries.size(); index += 2) {
				text << std::exchange(separator, ", ") << '[';
				appendConstant(text, tableTemplate->entries[index]);
				text << "]=";
				appendConstant(text, tableTemplate->entries[index + 1]);
			}
			text << '}';
			break;
		}
		case BcMode::func: {
			const u32 address = fn.kgc[value] + BLUA32_PROTO_SIZE;
			text << "function@" << std::hex << std::setw(8) << std::setfill('0') << address << std::dec;
			const i32 functionIndex = blua32FunctionIndexAtAddress(image, address);
			if (symbols && functionIndex >= 0) text << " (" << symbols->metadata.functionIds[static_cast<size_t>(functionIndex)] << ')';
			break;
		}
		case BcMode::jump:
			text << formatJumpTarget(decoded.pc, instructionJumpTarget(decoded.pc, value << 16), pcWidth);
			break;
		default: {
			const Bc bc = decoded.bc;
			if (bc == Bc::GETGL || bc == Bc::SETGL || bc == Bc::GETSGL || bc == Bc::SETSGL) {
				const bool system = bc == Bc::GETSGL || bc == Bc::SETSGL;
				const std::vector<std::string>& names = system ? image.systemGlobalNames : image.globalNames;
				text << (system ? "sys" : "gl") << value << " (" << names[value] << ')';
			} else {
				text << value;
			}
		}
	}
	return {field, mode, text.str(), std::nullopt};
}

std::vector<InstructionOperandDebugInfo> buildInstructionOperands(
	const DecodedInstruction& decoded,
	const Blua32ImageLayout& image,
	const Blua32SymbolsImage* symbols,
	const Blua32FunctionRecord& fn,
	int pcWidth
) {
	const size_t bc = static_cast<size_t>(decoded.bc);
	std::vector<InstructionOperandDebugInfo> operands;
	if (BC_MODE_A[bc] != BcMode::none) operands.push_back(describeOperand('a', BC_MODE_A[bc], decoded.a, decoded, image, symbols, fn, pcWidth));
	if (bcHasB(static_cast<u8>(bc))) {
		operands.push_back(describeOperand('b', BC_MODE_B[bc], decoded.b, decoded, image, symbols, fn, pcWidth));
		operands.push_back(describeOperand('c', BC_MODE_CD[bc], decoded.c, decoded, image, symbols, fn, pcWidth));
	} else if (BC_MODE_CD[bc] != BcMode::none) {
		operands.push_back(describeOperand('d', BC_MODE_CD[bc], decoded.d, decoded, image, symbols, fn, pcWidth));
	}
	return operands;
}

std::string compactWhitespace(std::string_view value) {
	std::string out;
	out.reserve(value.size());
	bool pendingSpace = false;
	for (char ch : value) {
		const unsigned char byte = static_cast<unsigned char>(ch);
		if (std::isspace(byte) != 0) {
			pendingSpace = !out.empty();
			continue;
		}
		if (pendingSpace) {
			out.push_back(' ');
			pendingSpace = false;
		}
		out.push_back(ch);
	}
	return out;
}

} // namespace

auto blua32FunctionIndexAtPc(const Blua32ImageLayout& image, u32 pc) -> u32 {
	const auto& functions = image.functions;
	size_t low = 0;
	size_t high = functions.size() - 1u;
	while (low < high) {
		const size_t middle = (low + high + 1u) >> 1;
		if (functions[middle].address <= pc) low = middle;
		else high = middle - 1u;
	}
	const Blua32FunctionRecord& fn = functions[low];
	if (pc < fn.address || pc >= fn.address + fn.codeByteCount) {
		throw BMSX_RUNTIME_ERROR("Instruction PC belongs to no BLua32 function.");
	}
	return static_cast<u32>(low);
}

auto describeBlua32InstructionAtPc(
	const Blua32ImageLayout& image,
	const Blua32SymbolsImage* symbols,
	u32 pc
) -> InstructionDebugInfo {
	const int pcWidth = hexWidth(image.header.textAddress + image.header.textByteCount - INSTRUCTION_BYTES);
	const Blua32FunctionRecord& fn = image.functions[blua32FunctionIndexAtPc(image, pc)];
	const DecodedInstruction decoded = decodeInstructionAtPc(image, pc);
	auto operands = buildInstructionOperands(decoded, image, symbols, fn, pcWidth);
	const char* name = BC_NAMES[static_cast<size_t>(decoded.bc)];
	std::string instructionText = name;
	for (size_t index = 0; index < operands.size(); ++index) {
		instructionText += index == 0 ? " " : ", ";
		instructionText += operands[index].text;
	}
	Blua32SourceRange sourceRange;
	if (symbols) {
		sourceRange = blua32SourceRangeAtPc(*symbols, image.header.textAddress, decoded.pc);
	}
	return InstructionDebugInfo{
		decoded.pc,
		formatPcHex(decoded.pc, pcWidth),
		decoded.bc,
		name,
		std::move(instructionText),
		std::move(operands),
		sourceRange,
	};
}

std::string formatSourceSnippet(const SourceRange& range, const std::string& source) {
	std::optional<std::string> snippet = extractSourceRangeText(range, source);
	if (!snippet) {
		return {};
	}
	std::string compact = compactWhitespace(*snippet);
	if (compact.empty()) {
		return "<empty>";
	}
	static constexpr size_t kMaxChars = 120;
	if (compact.size() <= kMaxChars) {
		return compact;
	}
	return compact.substr(0, kMaxChars - 3) + "...";
}

} // namespace bmsx
