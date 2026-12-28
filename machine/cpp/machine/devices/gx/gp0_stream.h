#pragma once

#include "common/compiler.h"
#include "machine/devices/gx/gpu_packet.h"
#include "spec/gx/gp0.h"

namespace bmsx {

constexpr u32 GX_GPU_GP0_INGRESS_COMMAND = 0u;
constexpr u32 GX_GPU_GP0_INGRESS_FIXED = 1u;
constexpr u32 GX_GPU_GP0_INGRESS_IMAGE_HEADER = 2u;
constexpr u32 GX_GPU_GP0_INGRESS_IMAGE_PAYLOAD = 3u;
constexpr u32 GX_GPU_GP0_INGRESS_POLYLINE_HEADER = 4u;
constexpr u32 GX_GPU_GP0_INGRESS_POLYLINE_PAYLOAD = 5u;

struct Gp0StreamCursor {
	u32 phase = GX_GPU_GP0_INGRESS_COMMAND;
	u32 wordsRemaining = 0u;
	u32 polylineWordsPerVertex = 0u;
	u32 polylinePayloadPhase = 0u;

	void begin(const Gp0Command& command) {
		wordsRemaining = command.wordCount - 1u;
		if (wordsRemaining == 0u) return;
		if (command.kind == GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) {
			phase = GX_GPU_GP0_INGRESS_IMAGE_HEADER;
		} else if (command.kind == GX_GPU_COMMAND_DRAW_POLYLINE) {
			phase = GX_GPU_GP0_INGRESS_POLYLINE_HEADER;
			polylineWordsPerVertex = command.positionStride;
			polylinePayloadPhase = 0u;
		} else {
			phase = GX_GPU_GP0_INGRESS_FIXED;
		}
	}

	void consumePayloadWords(u32 count) {
		wordsRemaining -= count;
		if (wordsRemaining == 0u) phase = GX_GPU_GP0_INGRESS_COMMAND;
	}

	void advancePayload(u32 word) {
		switch (phase) {
		case GX_GPU_GP0_INGRESS_FIXED:
		case GX_GPU_GP0_INGRESS_IMAGE_PAYLOAD:
			consumePayloadWords(1u);
			break;
		case GX_GPU_GP0_INGRESS_IMAGE_HEADER:
			if (--wordsRemaining == 0u) {
				phase = GX_GPU_GP0_INGRESS_IMAGE_PAYLOAD;
				wordsRemaining = ((gxGpuTransferWidth(word) * gxGpuTransferHeight(word)) + 1u) >> 1u;
			}
			break;
		case GX_GPU_GP0_INGRESS_POLYLINE_HEADER:
			if (--wordsRemaining == 0u) phase = GX_GPU_GP0_INGRESS_POLYLINE_PAYLOAD;
			break;
		case GX_GPU_GP0_INGRESS_POLYLINE_PAYLOAD:
			if (polylinePayloadPhase == 0u && (word & 0xf000f000u) == 0x50005000u) {
				phase = GX_GPU_GP0_INGRESS_COMMAND;
				polylineWordsPerVertex = 0u;
				polylinePayloadPhase = 0u;
			} else if (++polylinePayloadPhase == polylineWordsPerVertex) {
				polylinePayloadPhase = 0u;
			}
			break;
		default:
			BMSX_UNREACHABLE();
		}
	}
};

} // namespace bmsx
