#pragma once
#include "machine/devices/audio/command_fifo.h"
#include "machine/devices/audio/output_ring.h"
#if defined(BMSX_DIAGNOSTIC_APU)
#include "machine/devices/audio/diagnostic_timing.h"
#endif

namespace bmsx {

class ApuOutputMixer {
public:
	ApuOutputRing outputRing;
#if defined(BMSX_DIAGNOSTIC_APU)
	DiagnosticApuTiming timing;
#endif
	void rebind(AudioControllerState& s, Memory& memory);
	void publish(AudioControllerState& s);
	u32 render(AudioControllerState& s, Memory& memory, i64 frames);
	u32 steadyFrames(const AudioControllerState& s, i64 frames) const;
private:
	std::array<ApuSource, 32> sources{};
	ApuChanges changes;
	static constexpr u32 blockSize = 128;
	std::array<VoiceLevels, 32> levels;
	void renderBlock(AudioControllerState& s, u32 count);
	template<class T> void mixBlock(AudioControllerState& s, u32 count);
};

} // namespace bmsx
