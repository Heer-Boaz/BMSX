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
	void render(AudioControllerState& s, Memory& memory);
private:
	std::array<ApuSource, 32> sources{};
	ApuChanges changes;
	ApuMix mix;
};

} // namespace bmsx
