#pragma once

#include "common/types.h"
#include "spec/audio/apu.h"

namespace bmsx {

struct ApuPhaseStep {
	i64 wholeQ16 = 0;
	i32 remainder = 0;
};

void resolveApuPhaseStep(ApuPhaseStep& out, u32 rateStepQ16Word, u32 sourceSampleRateHz);

} // namespace bmsx
