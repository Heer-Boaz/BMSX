#include "libretro_state.h"

#include "common/endian.h"
#include "machine/runtime/runtime.h"
#include "machine/runtime/save_state/codec.h"

#include <cstring>

namespace bmsx {

// The largest payload this machine can encode: the frontend sizes its buffer once.
size_t libretroStateSize(const Runtime& runtime) {
	const auto& machine = runtime.machine;
	// Capturing VRAM runs every queued GPU command, so the only command words left are
	// those of an image load that has not received all its pixels: one that is live,
	// and one that the GPU set aside for the supervisor.
	constexpr size_t imageLoadBytes = 2u * GX_GPU_COMMAND_MAX_UPLOAD_WORD_COUNT * sizeof(u32);
	// Registers and FIFOs: about 42 KiB with every one of them full.
	constexpr size_t deviceStateBytes = 0x00040000u;
	return LIBRETRO_STATE_HEADER_BYTES + machine.memory.ramByteCount() + machine.gxGpu.readVramSnapshotBytes().size()
		+ APU_SAMPLE_RAM_BYTES + machine.cartridgeController.ramByteCount() + imageLoadBytes + deviceStateBytes;
}

bool serializeLibretroState(Runtime& runtime, std::span<u8> envelope) {
	const size_t envelopeBytes = libretroStateSize(runtime);
	if (envelope.size() < envelopeBytes) {
		return false;
	}
	const auto payload = envelope.first(envelopeBytes).subspan(LIBRETRO_STATE_HEADER_BYTES);
	const size_t payloadBytes = encodeRuntimeSaveState(captureRuntimeSaveState(runtime), payload);
	if (payloadBytes == 0) return false;
	writeLE32(envelope.data(), kSaveStateSignature);
	writeLE32(envelope.data() + 4u, static_cast<u32>(payloadBytes));
	std::memset(payload.data() + payloadBytes, 0, payload.size() - payloadBytes);
	return true;
}

bool unserializeLibretroState(Runtime& runtime, std::span<const u8> envelope) {
	const size_t envelopeBytes = libretroStateSize(runtime);
	if (envelope.size() < envelopeBytes) {
		return false;
	}
	if (readLE32(envelope.data()) != kSaveStateSignature) {
		return false;
	}
	const size_t payloadBytes = readLE32(envelope.data() + 4u);
	if (payloadBytes == 0 || payloadBytes > envelopeBytes - LIBRETRO_STATE_HEADER_BYTES) {
		return false;
	}
	applyRuntimeSaveState(
		runtime,
		decodeRuntimeSaveState(
			envelope.subspan(LIBRETRO_STATE_HEADER_BYTES, payloadBytes),
			runtime.machine.memory.ramByteCount(),
			runtime.machine.gxGpu.readVramSnapshotBytes().size()));
	return true;
}

} // namespace bmsx
