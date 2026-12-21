#include "libretro_state.h"

#include "common/endian.h"
#include "spec/blua32/instruction_format.h"
#include "machine/runtime/runtime.h"
#include "machine/runtime/save_state/codec.h"

#include <cstring>

namespace bmsx {

size_t libretroStateSize(const Runtime& runtime) {
	constexpr size_t kSaveStateBasePayloadCapacityBytes = 0x01000000u;
	// An in-flight CONCAT adds the sampled prefix and one (Value, length)
	// per nonempty source of the widest encoded C field.
	constexpr size_t concatCapacity = MAIN_RAM_SIZE + 12u * MAX_INSTRUCTION_C + 10u * sizeof(u32) + 1u;
	return LIBRETRO_STATE_HEADER_BYTES + kSaveStateBasePayloadCapacityBytes + concatCapacity
		+ runtime.machine.cartridgeController.ramByteCount();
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
