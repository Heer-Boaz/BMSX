#pragma once

#include "machine/devices/audio/output.h"
#include "machine/scheduler/budget.h"
#include "spec/audio/apu.h"

namespace bmsx {

class CPU;
class DmaController;
class IrqController;
class DeviceScheduler;

class AudioController {
public:
	AudioController(Memory&, CPU&, ApuOutputMixer&, DmaController&, IrqController&, DeviceScheduler&);
	void reset();
	void captureState(AudioControllerState& storage);
	void restoreState(const AudioControllerState& saved, i64 now);
	ApuOutputRing& synchronizeOutput();
	void onService(i64 now);
	void setVoiceClockHeld(bool held, i64 now);
	void setTiming(i64 cpuHz, i64 now);
	void dispose();
#if defined(BMSX_DIAGNOSTIC_APU)
	struct ClockCounters {
		i64 sampleSequence;
		u64 transferWords;
		u64 transferNs;
	};
	struct Diagnostics {
		ClockCounters clock;
		DiagnosticApuTiming mix;
		size_t queuedFrames;
	};
	Diagnostics diagnostics() const {
		return {{state.sampleSequence, transferWords, transferNs}, audioOutput.timing, audioOutput.outputRing.queuedFrames()};
	}
#endif
private:
	static u32 readThunk(void*, u32, MappedBusSignals);
	static void writeThunk(void*, u32, u32, MappedBusSignals);
	static bool readyThunk(void*, u32, MappedBusSignals);
	void resetState();
	u32 pending();
	void updateIrq();
	u32 read(u32 addr, u32 signals);
	void write(u32 addr, u32 word, u32 signals);
	bool ready(u32 signals);
	u32 edge(i64 frames);
	void synchronize(i64 now);
	void schedule(i64 now);
	Memory& memory;
	CPU& cpu;
	ApuOutputMixer& audioOutput;
	DmaController& dma;
	IrqController& irq;
	DeviceScheduler& scheduler;
	AudioControllerState state;
	i64 lastCycle = 0;
	i64 cpuHz = APU_SAMPLE_RATE_HZ;
	bool held = false;
	BudgetAccrual budget;
#if defined(BMSX_DIAGNOSTIC_APU)
	u64 transferWords = 0;
	u64 transferNs = 0;
#endif
};

} // namespace bmsx
