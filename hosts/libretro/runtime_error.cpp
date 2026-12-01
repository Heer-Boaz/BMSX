#include "runtime_error.h"

#include "machine/devices/system/controller.h"
#include "machine/runtime/runtime.h"
#include "rompack/tooling/blua32_media.h"
#include "rompack/tooling/disassembler.h"

#include <array>
#include <optional>
#include <sstream>
#include <string>

namespace bmsx {

void flushLibretroSystemOutput(
	Runtime& runtime,
	const retro_log_callback& logging
) {
	SystemDebugTransmit& output = runtime.machine.systemDebugTransmit;
	const u32 byteCount = output.availableByteCount();
	if (byteCount == 0u) {
		return;
	}
	// The printf logging ABI cannot carry NUL; display it without losing the tail.
	std::array<char, SYS_PRINT_BUFFER_BYTES * 2u> bytes;
	size_t storedBytes = 0u;
	for (u32 index = 0u; index < byteCount; ++index) {
		const u8 value = output.readByte();
		if (value == 0u) {
			bytes[storedBytes++] = '\\';
			bytes[storedBytes++] = '0';
		} else {
			bytes[storedBytes++] = static_cast<char>(value);
		}
	}
	size_t lineStart = 0u;
	for (size_t index = 0u; index < storedBytes; ++index) {
		if (bytes[index] == '\n') {
			logging.log(
				RETRO_LOG_INFO,
				"%.*s\n",
				static_cast<int>(index - lineStart),
				bytes.data() + lineStart);
			lineStart = index + 1u;
		}
	}
}

void reportLibretroRuntimeError(
	Runtime& runtime,
	const RomImage& systemRom,
	const std::array<std::optional<CartridgePackage>, CARTRIDGE_SLOT_COUNT>& cartridgePackages,
	std::string_view message,
	const retro_log_callback& logging
) {
	runtime.suspendExecution();
	std::ostringstream runtimeError;
	runtimeError << "Runtime error: " << message;
	const std::string runtimeErrorText = runtimeError.str();
	logging.log(RETRO_LOG_ERROR, "%s", runtimeErrorText.c_str());

	CPU& cpu = runtime.machine.cpu;
	Blua32ToolingMedia toolingMedia;
	const auto& systemBytes = runtime.machine.memory.systemRomStorage();
	toolingMedia.system = loadBlua32ToolingImage(
		RomImage{{systemBytes.data(), systemBytes.size()}, parseCartHeader(systemBytes.data(), systemBytes.size())},
		SYSTEM_ROM_BASE, SYSTEM_EXECUTION_DOMAIN_ID
	);
	const auto systemContracts = toolingMedia.system ? bindBlua32ImageContracts(toolingMedia.system->layout, {}) : Blua32BoundMetadata{};
	for (u32 slot = 0u; slot < CARTRIDGE_SLOT_COUNT; ++slot) {
		const auto* bytes = runtime.machine.cartridgeController.romStorage(slot);
		if (bytes == nullptr) continue;
		toolingMedia.cartridgeSlots[slot] =
			loadBlua32ToolingImage(
				RomImage{{bytes->data(), bytes->size()}, parseCartHeader(bytes->data(), bytes->size())},
				CART_ROM_BASE, static_cast<ExecutionDomainId>(slot));
		if (toolingMedia.cartridgeSlots[slot]) bindBlua32ImageContracts(toolingMedia.cartridgeSlots[slot]->layout, systemContracts.types, systemContracts.signatures);
	}
	const int executionDomainId = cpu.readLastExecutionDomain();
	const Blua32ToolingImage& toolingImage =
		*blua32ToolingImageForDomain(toolingMedia, executionDomainId);
	const Blua32ImageLayout& image = toolingImage.layout;
	const Blua32SymbolsImage* instructionSymbols = nullptr;
	if (toolingImage.symbols) {
		instructionSymbols = &*toolingImage.symbols;
	}
	const InstructionDebugInfo instruction = describeBlua32InstructionAtPc(
		image,
		instructionSymbols,
		cpu.lastPc
	);
	std::ostringstream summary;
	summary << "debug: pc=" << instruction.pcText << " op=" << instruction.opName;
	for (const InstructionOperandDebugInfo& operand : instruction.operands) {
		summary << ' ' << operand.label << '=' << operand.text;
	}
	const std::string summaryText = summary.str();
	logging.log(RETRO_LOG_ERROR, "%s", summaryText.c_str());
	const std::string instructionText =
		"debug: instr=" + instruction.pcText + ": " + instruction.instructionText;
	logging.log(RETRO_LOG_ERROR, "%s", instructionText.c_str());
	if (instruction.sourceRange) {
		const SourceRange& range = *instruction.sourceRange;
		std::ostringstream source;
		source << "debug: source=" << range.path << ':'
			<< range.start.line << ':' << range.start.column;
		const std::string sourceText = source.str();
		logging.log(RETRO_LOG_ERROR, "%s", sourceText.c_str());
	}

}

} // namespace bmsx
