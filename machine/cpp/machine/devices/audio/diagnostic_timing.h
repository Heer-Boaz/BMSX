#pragma once

#include "common/primitives.h"
#include <chrono>

namespace bmsx {

// Instrumented builds only. Per-edge and per-voice timings include clock overhead.
class DiagnosticAudioBlock {
public:
	explicit DiagnosticAudioBlock(u64& total) : m_total(total), m_start(Clock::now()) {}
	~DiagnosticAudioBlock() {
		m_total += std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now() - m_start).count();
	}
private:
	using Clock = std::chrono::steady_clock;
	u64& m_total;
	Clock::time_point m_start;
};

struct DiagnosticApuTiming {
	u64 frames = 0;
	u64 voiceFrames = 0;
	u64 channelFrames = 0;
	u64 badpVoiceFrames = 0;
	u64 filteredVoiceFrames = 0;
	u64 commands = 0;
	u64 plays = 0;
	u64 renderNs = 0;
	u64 badpVoiceNs = 0;
	u64 otherVoiceNs = 0;
	u64 outputNs = 0;
	u64 commandNs = 0;
};

} // namespace bmsx
