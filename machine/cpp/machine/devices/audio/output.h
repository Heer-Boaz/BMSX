#pragma once

#include "common/primitives.h"
#include "common/types.h"
#include "machine/devices/audio/badp_decoder.h"
#include "machine/devices/audio/biquad_filter.h"
#include "machine/devices/audio/contracts.h"
#if defined(BMSX_DIAGNOSTIC_APU)
#include "machine/devices/audio/diagnostic_timing.h"
#endif
#include "spec/audio/apu.h"
#include "machine/devices/audio/output_ring.h"
#include "machine/devices/audio/playback.h"
#include "machine/devices/audio/save_state.h"
#include "machine/devices/audio/source.h"

#include <array>

namespace bmsx {

class ApuOutputMixer final {
public:
	ApuOutputMixer();
	ApuOutputRing outputRing;
#if defined(BMSX_DIAGNOSTIC_APU)
	DiagnosticApuTiming timing;
#endif

	void resetPlaybackState();
	[[nodiscard]] auto captureState() const -> ApuOutputState;
	void playVoice(
		ApuAudioSlot slot,
		const ApuAudioSource& source,
		const ApuSourceByteView& sourceBytes,
		const ApuParameterRegisterWords& registerWords
	);
	void replaceVoiceSource(
		ApuAudioSlot slot,
		const ApuAudioSource& source,
		const ApuSourceByteView& sourceBytes,
		const ApuParameterRegisterWords& registerWords
	);
	void restoreVoice(
		ApuAudioSlot slot,
		const ApuAudioSource& source,
		const ApuSourceByteView& sourceBytes,
		const ApuParameterRegisterWords& registerWords,
		const ApuOutputVoiceState& state
	);
	void writeSlotRegisterWord(
		ApuAudioSlot slot,
		const ApuAudioSource& source,
		const ApuParameterRegisterWords& registerWords,
		u32 parameterIndex
	);
	void stopSlot(ApuAudioSlot slot, u32 fadeSamples = 0);
	void pauseSlot(ApuAudioSlot slot);
	void resumeSlot(ApuAudioSlot slot);
	void stopAllVoices();
	[[nodiscard]] auto samplesUntilNextEvent(i64 limit) const -> i64;
	[[nodiscard]] auto renderMachineFrames(i64 frameCount, i64 startSequence) -> u32;

private:
	static constexpr size_t MIX_BATCH_FRAMES = 128u;
	static constexpr size_t MIX_BATCH_SAMPLES = MIX_BATCH_FRAMES * 2u;

	struct VoiceRecord {
		bool active = false;
		bool resident = false;
		ApuAudioSlot slot = 0;
		u32 channels = 0;
		u32 bitsPerSample = 0;
		const u8* sourceBytes = nullptr;
		size_t dataOffset = 0;
		size_t frames = 0;
		u32 generatorKind = APU_GENERATOR_NONE;
		u32 generatorDutyQ12 = 0;
		ApuBadpSeekTable badpSeekTable;
		i64 loopStartQ16 = -1;
		i64 loopEndQ16 = -1;
		i64 cursorQ16 = 0;
		i32 phaseRemainder = 0;
		i64 phaseStepQ16 = 0;
		i32 phaseStepRemainder = 0;
		i32 gainQ12 = APU_GAIN_Q12_ONE;
		i32 fadeStepQ12 = 0;
		i32 fadeStepRemainder = 0;
		u32 fadeError = 0;
		u32 fadeSamplesRemaining = 0;
		u32 fadeSamplesTotal = 0;
		BiquadFilterState filter;
		bool usesBadp = false;
		ApuBadpDecoderState badp;
		ApuBadpTransition badpTransition;
		const u64* sourceRevision = &APU_ROM_SOURCE_REVISION;
	};

	friend auto captureApuOutputVoiceState(const VoiceRecord& record) -> ApuOutputVoiceState;
	friend void restoreApuOutputVoiceState(VoiceRecord& record, const ApuOutputVoiceState& state);

	[[nodiscard]] auto renderMachineBatch(size_t frameCount, i64 startSequence) -> u32;
	void bindVoiceSource(
		VoiceRecord& record,
		const ApuAudioSource& source,
		const ApuSourceByteView& sourceBytes,
		const ApuParameterRegisterWords& registerWords
	);
	void configurePhaseStep(VoiceRecord& record, u32 rateStepQ16Word, u32 sampleRateHz);
	void applyVoiceGainQ12(VoiceRecord& record, u32 gainQ12Word);
	void configureFade(VoiceRecord& record, u32 fadeSamples);
	void applyVoiceLoopBounds(VoiceRecord& record, const ApuAudioSource& source);
	void seekVoice(VoiceRecord& record, u32 startFrame);
	void primeVoiceDecoder(VoiceRecord& record);
	void readVoiceFrame(VoiceRecord& record, size_t frame);
	static auto wrapLoopCursor(i64 cursorQ16, i64 loopStartQ16, i64 loopEndQ16) -> i64;

	std::array<VoiceRecord, APU_SLOT_COUNT> m_voices{};
	std::array<i64, MIX_BATCH_SAMPLES> m_mixBuffer{};
	std::array<i16, MIX_BATCH_SAMPLES> m_renderBuffer{};
	ApuPhaseStep m_phaseStep{};
	i32 m_sampledLeft = 0;
	i32 m_sampledRight = 0;
};

} // namespace bmsx
