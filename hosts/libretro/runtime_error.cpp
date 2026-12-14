#include "runtime_error.h"
#include "common/endian.h"
#include "spec/blua32/diagnostics.h"

#include "machine/devices/system/controller.h"
#include "machine/runtime/runtime.h"
#include "rompack/tooling/blua32_media.h"
#include "rompack/tooling/disassembler.h"

#include <array>
#include <iomanip>
#include <optional>
#include <sstream>
#include <string>

namespace bmsx {
namespace {

struct Blua32SourcePosition {
	std::string_view path;
	u32 line;
	u32 column;
};

auto blua32DiagnosticPosition(const RomImage& rom, u32 pc) -> std::optional<Blua32SourcePosition> {
	const u32 offset = rom.header.blua32DiagnosticDirectoryOffset;
	if (offset == 0) return std::nullopt;
	const u8* directory = rom.bytes.data() + offset;
	const u8* files = directory + readLE32(directory + BLUA32_DIAGNOSTIC_DIRECTORY_FILE_TABLE_OFFSET);
	u32 first = 0, last = readLE32(directory + BLUA32_DIAGNOSTIC_DIRECTORY_RANGE_COUNT_OFFSET);
	const u8* ranges = files - last * BLUA32_DIAGNOSTIC_RANGE_RECORD_SIZE;
	while (first < last) {
		const u32 mid = (first + last) >> 1;
		if (readLE32(ranges + mid * BLUA32_DIAGNOSTIC_RANGE_RECORD_SIZE) <= pc) first = mid + 1;
		else last = mid;
	}
	if (first == 0) return std::nullopt;
	const u8* range = ranges + (first - 1) * BLUA32_DIAGNOSTIC_RANGE_RECORD_SIZE;
	const u32 lineFile = readLE32(range + BLUA32_DIAGNOSTIC_RANGE_LINE_FILE_OFFSET);
	if (lineFile == BLUA32_DIAGNOSTIC_NO_SOURCE) return std::nullopt;
	const u8* file = files + (lineFile & 0xffffu) * BLUA32_DIAGNOSTIC_FILE_RECORD_SIZE;
	const auto* path = reinterpret_cast<const char*>(directory + readLE32(file + BLUA32_DIAGNOSTIC_FILE_PATH_OFFSET));
	return Blua32SourcePosition{
		std::string_view(path, readLE32(file + BLUA32_DIAGNOSTIC_FILE_PATH_BYTE_COUNT_OFFSET)),
		lineFile >> 16, readLE32(range + BLUA32_DIAGNOSTIC_RANGE_COLUMN_OFFSET)
	};
}

} // namespace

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
	const std::optional<CartridgePackage>& cartridgePackage,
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
	toolingMedia.system = loadBlua32ToolingImage(
		systemRom,
		SYSTEM_ROM_BASE, std::nullopt
	);
	if (cartridgePackage) {
		toolingMedia.cartridge = loadBlua32ToolingImage(
			RomImage{cartridgePackage->bytes, cartridgePackage->header},
			CART_ROM_BASE, std::nullopt, &toolingMedia.system->layout);
	}
	const int frameDepth = cpu.getFrameDepth();
	const int topFrameIndex = frameDepth - 1;
	const int executionDomainId = cpu.readLastExecutionDomain();
	const Blua32ToolingImage& toolingImage =
		*blua32ToolingImageForDomain(toolingMedia, executionDomainId);
	const Blua32ImageLayout& image = toolingImage.layout;
	const auto position = [&](int domain, u32 pc) {
		return blua32DiagnosticPosition(domain == SYSTEM_EXECUTION_DOMAIN_ID ? systemRom
			: RomImage{cartridgePackage->bytes, cartridgePackage->header}, pc);
	};
	const InstructionDebugInfo instruction = describeBlua32InstructionAtPc(
		image,
		nullptr,
		cpu.lastPc
	);
	int instructionFrameIndex = -1;
	for (int frameIndex = topFrameIndex; frameIndex >= 0; --frameIndex) {
		if (cpu.readFrameExecutionDomain(frameIndex) != executionDomainId) {
			continue;
		}
		const u32 functionAddress = cpu.readFrameFunctionAddress(frameIndex);
		const u32 functionIndex = blua32FunctionIndexAtAddress(image, functionAddress);
		const Blua32FunctionRecord& function = image.functions[functionIndex];
		if (cpu.lastPc >= function.codeAddress
			&& cpu.lastPc < function.codeAddress + function.codeByteCount) {
			instructionFrameIndex = frameIndex;
			break;
		}
	}
	const int registerCount = instructionFrameIndex >= 0
		? cpu.getFrameRegisterCount(instructionFrameIndex)
		: 0;
	std::ostringstream summary;
	summary << "debug: pc=" << instruction.pcText << " op=" << instruction.opName;
	for (const InstructionOperandDebugInfo& operand : instruction.operands) {
		summary << ' ' << operand.label << '=' << operand.text;
		if (operand.registerIndex && *operand.registerIndex < registerCount) {
			summary << '(' << valueToString(
				cpu.readFrameRegister(instructionFrameIndex, *operand.registerIndex),
				cpu.stringPool()
			) << ')';
		}
	}
	const std::string summaryText = summary.str();
	logging.log(RETRO_LOG_ERROR, "%s", summaryText.c_str());
	const std::string instructionText =
		"debug: instr=" + instruction.pcText + ": " + instruction.instructionText;
	logging.log(RETRO_LOG_ERROR, "%s", instructionText.c_str());
	const auto range = position(executionDomainId, cpu.lastPc);
	if (range) {
		logging.log(RETRO_LOG_ERROR, "debug: source=%.*s:%u:%u", static_cast<int>(range->path.size()),
			range->path.data(), range->line, range->column);
	}

	if (frameDepth == 0) {
		std::ostringstream frame;
		if (range) {
			frame << "  at <current> (" << range->path << ':'
				<< range->line << ':' << range->column << ')';
		} else {
			frame << "  at <current> (pc=0x" << std::hex << cpu.lastPc << ')';
		}
		const std::string frameText = frame.str();
		logging.log(RETRO_LOG_ERROR, "%s", frameText.c_str());
		return;
	}

	for (int frameIndex = 0; frameIndex < frameDepth; ++frameIndex) {
		const int frameDomainId = cpu.readFrameExecutionDomain(frameIndex);
		const Blua32ToolingImage& frameToolingImage =
			*blua32ToolingImageForDomain(toolingMedia, frameDomainId);
		const Blua32ImageLayout& frameImage = frameToolingImage.layout;
		const u32 functionAddress = cpu.readFrameFunctionAddress(frameIndex);
		const u32 functionIndex =
			blua32FunctionIndexAtAddress(frameImage, functionAddress);
		const Blua32FunctionRecord& function = frameImage.functions[functionIndex];
		const u32 pc = frameIndex + 1 < frameDepth && !cpu.readFrameReturnsToCompletionLatch(frameIndex + 1)
			? cpu.readFrameCallSitePc(frameIndex + 1)
			: executionDomainId == frameDomainId
				&& cpu.lastPc >= function.codeAddress
				&& cpu.lastPc < function.codeAddress + function.codeByteCount
				? cpu.lastPc
				: cpu.readFramePc(frameIndex);
		std::ostringstream frame;
		frame << "  at function@0x" << std::hex << functionAddress << std::dec;
		if (const auto location = position(frameDomainId, pc)) {
			frame << " (" << location->path << ':' << location->line << ':' << location->column << ')';
		} else {
			frame << " (pc=0x" << std::hex << pc << ')';
		}
		const std::string frameText = frame.str();
		logging.log(RETRO_LOG_ERROR, "%s", frameText.c_str());
	}
}

} // namespace bmsx
