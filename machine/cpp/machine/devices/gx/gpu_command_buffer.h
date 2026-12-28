#pragma once

#include "machine/devices/gx/gpu_command_storage.h"

#include <algorithm>
#include <cstddef>
#include <vector>

namespace bmsx {

struct GxGpuCommandBufferState {
	size_t commandCount = 0u;
	size_t presentCommandCount = 0u;
	size_t wordCount = 0u;
	std::vector<u8> commandKind;
	std::vector<u8> commandOpcode;
	std::vector<u32> commandWordStart;
	std::vector<u32> commandWordCount;
	std::vector<u32> commandDrawModeWord;
	std::vector<u32> commandVramYAddressExtensionWord;
	std::vector<u32> commandTextureWindowWord;
	std::vector<u32> commandDrawingAreaTopLeftWord;
	std::vector<u32> commandDrawingAreaBottomRightWord;
	std::vector<u32> commandDrawingOffsetWord;
	std::vector<u32> commandMaskBitModeWord;
	std::vector<u8> commandSkippedLineParity;
	std::vector<u32> words;
};

struct GxGpuCommandBuffer : GxGpuCommandStorage {
private:
	inline static u32 nextSerial = 0u;

	void publishRevision() {
		nextSerial += 1u;
		serial = nextSerial;
	}

public:
	void reset(bool published) {
		publishRevision();
		// Reset can discard ingress while earlier work is still being
		// read. Only the unpublished suffix is writable in that case.
		if (!published || commandHead == 0u) {
			commandHead = 0u;
			wordHead = 0u;
			drawCount = 0u;
		} else if (commandCount != 0u) {
			drawCount = commandDrawIndex[commandHead];
		}
		commandCount = 0u;
		presentCommandCount = 0u;
		wordCount = 0u;
	}

	GxGpuCommandBufferState captureState() const {
		GxGpuCommandBufferState state;
		state.commandCount = commandCount;
		state.presentCommandCount = presentCommandCount;
		state.wordCount = wordCount;
		state.commandKind.assign(commandKind.data() + commandHead, commandKind.data() + commandEnd());
		state.commandOpcode.assign(commandOpcode.data() + commandHead, commandOpcode.data() + commandEnd());
		state.commandWordStart.resize(commandCount);
		for (size_t i = 0u; i < commandCount; ++i) state.commandWordStart[i] = commandWordStart[commandHead + i] - static_cast<u32>(wordHead);
		state.commandWordCount.assign(commandWordCount.data() + commandHead, commandWordCount.data() + commandEnd());
		state.commandDrawModeWord.assign(commandDrawModeWord.data() + commandHead, commandDrawModeWord.data() + commandEnd());
		state.commandVramYAddressExtensionWord.assign(commandVramYAddressExtensionWord.data() + commandHead, commandVramYAddressExtensionWord.data() + commandEnd());
		state.commandTextureWindowWord.assign(commandTextureWindowWord.data() + commandHead, commandTextureWindowWord.data() + commandEnd());
		state.commandDrawingAreaTopLeftWord.assign(commandDrawingAreaTopLeftWord.data() + commandHead, commandDrawingAreaTopLeftWord.data() + commandEnd());
		state.commandDrawingAreaBottomRightWord.assign(commandDrawingAreaBottomRightWord.data() + commandHead, commandDrawingAreaBottomRightWord.data() + commandEnd());
		state.commandDrawingOffsetWord.assign(commandDrawingOffsetWord.data() + commandHead, commandDrawingOffsetWord.data() + commandEnd());
		state.commandMaskBitModeWord.assign(commandMaskBitModeWord.data() + commandHead, commandMaskBitModeWord.data() + commandEnd());
		state.commandSkippedLineParity.assign(commandSkippedLineParity.data() + commandHead, commandSkippedLineParity.data() + commandEnd());
		state.words.assign(words.data() + wordHead, words.data() + wordEnd());
		return state;
	}

	void restoreState(const GxGpuCommandBufferState& state) {
		publishRevision();
		commandHead = 0u;
		commandCount = state.commandCount;
		presentCommandCount = state.presentCommandCount;
		wordHead = 0u;
		wordCount = state.wordCount;
		std::copy_n(state.words.data(), wordCount, words.data());
		drawCount = 0u;
		for (size_t index = 0u; index < commandCount; index += 1u) {
			commandKind[index] = state.commandKind[index];
			commandOpcode[index] = state.commandOpcode[index];
			commandWordStart[index] = state.commandWordStart[index];
			commandWordCount[index] = state.commandWordCount[index];
			commandDrawModeWord[index] = state.commandDrawModeWord[index];
			commandVramYAddressExtensionWord[index] = state.commandVramYAddressExtensionWord[index];
			commandTextureWindowWord[index] = state.commandTextureWindowWord[index];
			commandDrawingAreaTopLeftWord[index] = state.commandDrawingAreaTopLeftWord[index];
			commandDrawingAreaBottomRightWord[index] = state.commandDrawingAreaBottomRightWord[index];
			commandDrawingOffsetWord[index] = state.commandDrawingOffsetWord[index];
			commandMaskBitModeWord[index] = state.commandMaskBitModeWord[index];
			commandSkippedLineParity[index] = state.commandSkippedLineParity[index];
			appendDrawLayout(index);
		}
	}

	void retireCommandsPreservingVram(size_t retiredCommands) {
		if (retiredCommands == 0u) return;
		commandHead += retiredCommands;
		commandCount -= retiredCommands;
		// The word tail can contain an image load still receiving its payload.
		const size_t end = wordEnd();
		wordHead = commandWordStart[commandHead - 1u] + commandWordCount[commandHead - 1u];
		wordCount = end - wordHead;
		presentCommandCount = retiredCommands < presentCommandCount
			? presentCommandCount - retiredCommands
			: 0u;
	}

	// Only the acknowledged, empty streams wrap. A live tail keeps absolute
	// command, draw and upload addresses without moving or rebasing any data.
	void releaseConsumedSpace() {
		if (commandCount != 0u || commandHead == 0u) return;
		commandHead = 0u;
		drawCount = 0u;
		if (wordCount == 0u) wordHead = 0u;
		publishRevision();
	}

	void truncateWords(size_t end) {
		wordCount = end - wordHead;
		if (wordCount == 0u && commandHead == 0u) wordHead = 0u;
	}

	size_t appendWords(const u32* sourceWords, size_t sourceWordCount) {
		const size_t start = wordEnd();
		std::copy_n(sourceWords, sourceWordCount, words.data() + start);
		wordCount += sourceWordCount;
		return start;
	}

	void pushPreparedCommand(const GxGpuPacket& packet, size_t wordStart) {
		const size_t index = commandEnd();
		const auto& state = packet.drawState;
		commandKind[index] = packet.kind;
		commandOpcode[index] = packet.opcode;
		commandWordStart[index] = static_cast<u32>(wordStart);
		commandWordCount[index] = packet.wordCount;
		commandDrawModeWord[index] = state.drawModeWord;
		commandVramYAddressExtensionWord[index] = state.vramYAddressExtensionWord;
		commandTextureWindowWord[index] = state.textureWindowWord;
		commandDrawingAreaTopLeftWord[index] = state.drawingAreaTopLeftWord;
		commandDrawingAreaBottomRightWord[index] = state.drawingAreaBottomRightWord;
		commandDrawingOffsetWord[index] = state.drawingOffsetWord;
		commandMaskBitModeWord[index] = state.maskBitModeWord;
		commandSkippedLineParity[index] = state.skippedLineParity;
		commandDrawIndex[index] = static_cast<u16>(drawCount);
		if (packet.kind >= GX_GPU_COMMAND_DRAW_POLYGON && packet.kind <= GX_GPU_COMMAND_DRAW_RECTANGLE) {
			drawVertexCount[drawCount] = packet.vertexCount;
			drawPositionStride[drawCount] = packet.positionStride;
			drawColorStride[drawCount] = packet.colorStride;
			drawRectangleSize[drawCount] = packet.rectangleSize;
			++drawCount;
		}
		++commandCount;
	}
};

} // namespace bmsx
