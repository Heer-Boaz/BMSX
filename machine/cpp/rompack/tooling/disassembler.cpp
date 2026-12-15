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

struct DecodedDebugInstruction : DecodedOperation {
	u32 pc;
	u8 bc;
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

std::string formatBoolLiteral(int value) {
	return value != 0 ? "true" : "false";
}

std::string formatValueCountLiteral(int value) {
	return value == 0 ? "*" : std::to_string(decodeValueCount(value, 0));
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

std::string formatConstValue(const Blua32ImageLayout& image, int index) {
	std::ostringstream text;
	text << 'k' << index << '(';
	appendConstant(text, image.constants[static_cast<size_t>(index)]);
	text << ')';
	return text.str();
}

// TDUP's constant is its template's ordinal (LuaJIT's KGC table).
std::string formatTemplateOperand(const Blua32ImageLayout& image, u32 constantIndex) {
	const u32 ordinal = static_cast<u32>(std::get<i32>(image.constants[constantIndex]));
	const Blua32TableTemplate& tableTemplate = image.tableTemplates[ordinal];
	std::ostringstream text;
	text << "template" << ordinal << '{';
	const char* separator = "";
	for (const Blua32EncodedConstant& value : tableTemplate.array) {
		text << std::exchange(separator, ", ");
		appendConstant(text, value);
	}
	for (size_t index = 0; index < tableTemplate.entries.size(); index += 2) {
		text << std::exchange(separator, ", ") << '[';
		appendConstant(text, tableTemplate.entries[index]);
		text << "]=";
		appendConstant(text, tableTemplate.entries[index + 1]);
	}
	text << '}';
	return text.str();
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

std::string formatFunctionOperand(
	const Blua32ImageLayout& image,
	const Blua32SymbolsImage* symbols,
	u32 constantIndex
) {
	const u32 address = static_cast<u32>(std::get<i32>(image.constants[constantIndex]));
	std::ostringstream text;
	text << "function@" << formatPcHex(address, 8);
	const u32 first = image.header.functionTableAddress;
	const u32 end = first + image.header.functionCount * BLUA32_FUNCTION_RECORD_SIZE;
	if (symbols && address >= first && address < end) {
		const size_t functionIndex = (address - first) / BLUA32_FUNCTION_RECORD_SIZE;
		text << " (" << symbols->metadata.functionIds[functionIndex] << ')';
	}
	return text.str();
}

std::string formatGlobalSlotOperand(const Blua32ImageLayout& image, int slot, bool system) {
	const char* prefix = system ? "sys" : "gl";
	const std::vector<std::string>& names = system ? image.systemGlobalNames : image.globalNames;
	return std::string(prefix) + std::to_string(slot) + " (" + names[static_cast<size_t>(slot)] + ")";
}

InstructionOperandDebugInfo registerOperand(const char* label, int index) {
	return InstructionOperandDebugInfo{label, "r" + std::to_string(index), index};
}

InstructionOperandDebugInfo plainOperand(const char* label, std::string text) {
	return InstructionOperandDebugInfo{label, std::move(text), std::nullopt};
}

InstructionOperandDebugInfo rkOperand(const char* label, const Blua32ImageLayout& image, int operand) {
	return operand < 0 ? plainOperand(label, formatConstValue(image, -1 - operand))
		: registerOperand(label, operand);
}

DecodedDebugInstruction decodeInstructionAtPc(const Blua32ImageLayout& image, u32 pc) {
	if ((pc % INSTRUCTION_BYTES) != 0u) throw BMSX_RUNTIME_ERROR("Instruction PC is not aligned.");
	const auto& order = image.functionsByCodeAddress;
	const auto next = std::upper_bound(order.begin(), order.end(), pc,
		[&](u32 value, u32 index) { return value < image.functions[index].codeAddress; });
	if (next == order.begin()) throw BMSX_RUNTIME_ERROR("Instruction PC belongs to no BLua32 function.");
	const auto& function = image.functions[*(next - 1)];
	if (pc - function.codeAddress >= function.codeByteCount) throw BMSX_RUNTIME_ERROR("Instruction PC belongs to no BLua32 function.");
	const u32 word = readInstructionWord(image.textBytes, (pc - image.header.textAddress) / INSTRUCTION_BYTES);
	const u8 bc = instructionOp(word);
	if (bc >= BC_COUNT) throw BMSX_RUNTIME_ERROR("Instruction has an unassigned opcode.");
	return {decodeOperation(word, pc, function.constantBase), pc, bc};
}

std::vector<InstructionOperandDebugInfo> buildInstructionOperands(const DecodedDebugInstruction& decoded, const Blua32ImageLayout& image, const Blua32SymbolsImage* symbols, int pcWidth) {
	switch (decoded.op) {
		case OpCode::MOV:
			return {registerOperand("dst", decoded.a), registerOperand("src", decoded.b)};
		case OpCode::TBC:
			return {registerOperand("closing value", decoded.a)};
		case OpCode::ERRNNIL:
			return {registerOperand("global value", decoded.a)};
		case OpCode::KBOOL:
			return {registerOperand("dst", decoded.a), plainOperand("value", decoded.b ? "true" : "false")};
		case OpCode::SETLIST:
			return {registerOperand("table", decoded.a), plainOperand("first key", formatInteger(decoded.bx + 1))};
		case OpCode::ITERN:
			return {registerOperand("control", decoded.a), plainOperand("results", std::to_string(decoded.c - 1))};
		case OpCode::KSMI:
			return {registerOperand("dst", decoded.a), plainOperand("imm", formatInteger(static_cast<i32>(decoded.bx)))};
		case OpCode::LOADK:
			return {registerOperand("dst", decoded.a), plainOperand("const", formatConstValue(image, decoded.bx))};
		case OpCode::LOADKR:
			return {registerOperand("dst", decoded.a), registerOperand("const_index", decoded.b)};
		case OpCode::LOADNIL:
			return {registerOperand("base", decoded.a), plainOperand("count", std::to_string(decoded.b))};
		case OpCode::GETGL:
			return {registerOperand("dst", decoded.a), plainOperand("slot", formatGlobalSlotOperand(image, decoded.bx, decoded.b != 0))};
		case OpCode::SETGL:
			return {registerOperand("src", decoded.a), plainOperand("slot", formatGlobalSlotOperand(image, decoded.bx, decoded.b != 0))};
		case OpCode::GETI:
			return {registerOperand("dst", decoded.a), registerOperand("table", decoded.b), plainOperand("index", std::to_string(decoded.c))};
		case OpCode::SETI:
			return {registerOperand("table", decoded.a), plainOperand("index", std::to_string(decoded.b)), rkOperand("value", image, decoded.c)};
		case OpCode::GETFIELD:
			return {registerOperand("dst", decoded.a), registerOperand("table", decoded.b), plainOperand("field", formatConstValue(image, decoded.c))};
		case OpCode::SETFIELD: {
			std::vector operands{registerOperand("table", decoded.a), plainOperand("field", formatConstValue(image, decoded.b)),
				rkOperand("value", image, decoded.c)};
			return operands;
		}
		case OpCode::SELF:
			return {registerOperand("fn_dst", decoded.a), plainOperand("self_dst", "r" + std::to_string(decoded.a + 1)), registerOperand("table", decoded.b), plainOperand("field", formatConstValue(image, decoded.c))};
		case OpCode::GETT:
			return {registerOperand("dst", decoded.a), registerOperand("table", decoded.b), registerOperand("key", decoded.c)};
		case OpCode::SETT:
			return {registerOperand("table", decoded.a), registerOperand("key", decoded.b), rkOperand("value", image, decoded.c)};
		case OpCode::NEWT:
			return {registerOperand("dst", decoded.a), plainOperand("array", std::to_string(decoded.b)), plainOperand("hash", std::to_string(decoded.c))};
		case OpCode::TDUP:
			return {registerOperand("dst", decoded.a), plainOperand("template", formatTemplateOperand(image, decoded.bx))};
		case OpCode::ADD:
		case OpCode::SUB:
		case OpCode::MUL:
		case OpCode::DIV:
		case OpCode::MOD:
		case OpCode::FLOORDIV:
		case OpCode::POW:
		case OpCode::BAND:
		case OpCode::BOR:
		case OpCode::BXOR:
		case OpCode::SHL:
		case OpCode::SHR:
		case OpCode::CONCAT:
			return {registerOperand("dst", decoded.a), rkOperand("left", image, decoded.b), rkOperand("right", image, decoded.c)};
		case OpCode::CONCATN:
			return {registerOperand("dst", decoded.a), registerOperand("base", decoded.b), plainOperand("count", std::to_string(decoded.c))};
		case OpCode::ABS:
		case OpCode::FLOOR:
		case OpCode::CEIL:
		case OpCode::ROUND:
		case OpCode::UNM:
		case OpCode::NOT:
		case OpCode::LEN:
		case OpCode::BNOT:
			return {registerOperand("dst", decoded.a), registerOperand("value", decoded.b)};
		case OpCode::EQ:
		case OpCode::LT:
		case OpCode::LE:
			return {plainOperand("expect", formatBoolLiteral(decoded.a)), rkOperand("left", image, decoded.b), rkOperand("right", image, decoded.c)};
		case OpCode::JMP: case OpCode::UCLO: {
			auto jump = plainOperand("jump", formatJumpTarget(decoded.pc, decoded.bx, pcWidth));
			if (decoded.op == OpCode::JMP) return {std::move(jump)};
			return {registerOperand("close from", decoded.a), std::move(jump)};
		}
		case OpCode::ISNEXT:
		case OpCode::ITERL:
			return {registerOperand("control", decoded.a), plainOperand("jump", formatJumpTarget(decoded.pc, decoded.bx, pcWidth))};
		case OpCode::JMPIF:
		case OpCode::FORPREP:
		case OpCode::FORLOOP:
		case OpCode::JMPIFNOT:
			return {registerOperand("cond", decoded.a), plainOperand("jump", formatJumpTarget(decoded.pc, decoded.bx, pcWidth))};
		case OpCode::CLOSURE:
			if (decoded.c != 0) {
				return {
					registerOperand("dst", decoded.a),
					registerOperand("function_address", decoded.bx),
				};
			}
			return {
				registerOperand("dst", decoded.a),
				plainOperand(
					"function",
					formatFunctionOperand(image, symbols, static_cast<u32>(decoded.bx))
				),
			};
		case OpCode::GETUP:
			return {registerOperand("dst", decoded.a), plainOperand("upvalue", "u" + std::to_string(decoded.b))};
		case OpCode::SETUP:
			return {registerOperand("src", decoded.a), plainOperand("upvalue", "u" + std::to_string(decoded.b))};
		case OpCode::VARARG:
			return {registerOperand("dst", decoded.a), plainOperand("count", decoded.b == VARARG_COUNT ? "#" : formatValueCountLiteral(decoded.b))};
		case OpCode::CALLT:
			return {registerOperand("callee", decoded.a), plainOperand("args", formatValueCountLiteral(decoded.b))};
		case OpCode::CALL:
			return {registerOperand("callee", decoded.a), plainOperand("args", formatValueCountLiteral(decoded.b)), plainOperand("returns", formatValueCountLiteral(decoded.c))};
		case OpCode::RET:
			return {registerOperand("base", decoded.a), plainOperand("count", formatValueCountLiteral(decoded.b))};
		case OpCode::LOAD_MEM_D:
			return {registerOperand("dst", decoded.a), registerOperand("base", decoded.b), plainOperand("disp", std::to_string(decoded.bx << 2))};
		case OpCode::STORE_MEM_D:
			return {registerOperand("src", decoded.a), registerOperand("base", decoded.b), plainOperand("disp", std::to_string(decoded.bx << 2))};

		case OpCode::STORE_MEM_WORDS:
			return {registerOperand("src_base", decoded.a), registerOperand("addr", decoded.b), plainOperand("count", std::to_string(decoded.c))};
		case OpCode::MFC0:
			return {registerOperand("dst", decoded.a), plainOperand("cp0", "c" + std::to_string(decoded.b))};
		case OpCode::MTC0:
			return {registerOperand("src", decoded.a), plainOperand("cp0", "c" + std::to_string(decoded.b))};
		case OpCode::RFE:
			return {};
		case OpCode::HALT:
			return {};
	}
	throw BMSX_RUNTIME_ERROR("Unexpected semantic operation in operand formatter.");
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

auto describeBlua32InstructionAtPc(
	const Blua32ImageLayout& image,
	const Blua32SymbolsImage* symbols,
	u32 pc
) -> InstructionDebugInfo {
	const int pcWidth = hexWidth(image.header.textAddress + image.header.textByteCount - INSTRUCTION_BYTES);
	const DecodedDebugInstruction decoded = decodeInstructionAtPc(image, pc);
	auto operands = buildInstructionOperands(decoded, image, symbols, pcWidth);
	std::string instructionText = BC_NAMES[decoded.bc];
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
		decoded.op,
		OPCODE_NAMES[static_cast<size_t>(decoded.op)],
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
