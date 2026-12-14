#include "machine/devices/audio/output.h"
#include "machine/devices/audio/effects.h"

namespace bmsx {

void ApuOutputMixer::rebind(AudioControllerState& s, Memory& memory) {
	for (u32 slot = 0; slot < 32; ++slot) {
		if (s.active & (1u << slot)) {
			bindSource(memory, s.sampleRam.data(), slot, s.voices[slot], sources[slot], true);
		}
	}
}

void ApuOutputMixer::publish(AudioControllerState& s) {
	auto& r = s.registers;
	if (s.sampleSequence != 0) {
		outputRing.writeFrame(s.dac, s.sampleSequence - 1);
		if (s.effects.registers[16] & 3) publishEffects(s.effects, s.sampleRam.data());
	}
	if (s.late) {
		r[25] += s.late;
		s.raised |= 64;
		s.late = 0;
	}
	u32 active = s.active;
	while (active != 0) {
		const auto slot = 31 - std::countl_zero(active);
		const auto bit = 1u << slot;
		active ^= bit;
		auto& v = s.voices[slot];
		v.publishedPos = u32(v.position >> 16);
		v.publishedFrac = v.position & 65535;
		v.publishedStep = v.step;
		v.publishedEnv = v.level | (v.stage << 24) | (v.reflected << 27);
		if (s.ended & bit) {
			v.endTag = v.words[v.bank + 17];
			v.endTime = u32(s.sampleSequence - 1);
			++r[53];
		}
		if (s.marked & bit) ++r[54];
	}
	s.active &= ~s.ended;
	s.paused &= s.active;
	r[13] = s.active;
	r[14] = s.paused;
	r[15] |= s.ended;
	r[16] |= s.marked;
}

void ApuOutputMixer::render(AudioControllerState& s, Memory& memory) {
	s.ended = 0;
	s.marked = 0;
	if (s.music.count || s.live.count) {
#if defined(BMSX_DIAGNOSTIC_APU)
		DiagnosticAudioBlock timer(timing.commandNs);
#endif
		if (s.music.count) takeRecords(s, s.music, s.musicWords.data(), 255, 48, changes);
		if (s.live.count) takeRecords(s, s.live, s.liveWords.data(), 31, 16, changes);

#if defined(BMSX_DIAGNOSTIC_APU)
		timing.commands += s.music.taken + s.live.taken;
		timing.plays += std::popcount(changes.actions[0] | changes.actions[1]);
#endif
		if (changes.dirty) applyRecords(s, memory, sources.data(), changes);
	}
#if defined(BMSX_DIAGNOSTIC_APU)
	++timing.frames;
#endif
	u32 active = s.active & ~s.paused;
	if (!active && !(s.effects.registers[16] & 3)) {
		s.dac = 0;
		return;
	}
	mix.dryL = 0;
	mix.dryR = 0;
	mix.sendAL = 0;
	mix.sendAR = 0;
	mix.sendBL = 0;
	mix.sendBR = 0;
	while (active != 0) {
		const auto slot = 31 - std::countl_zero(active);
		const auto bit = 1u << slot;
		active ^= bit;

#if defined(BMSX_DIAGNOSTIC_APU)
		DiagnosticAudioBlock timer(sources[slot].badp ? timing.badpVoiceNs : timing.otherVoiceNs);
		++timing.voiceFrames;
		++timing.channelFrames;
		timing.badpVoiceFrames += sources[slot].badp;
		timing.filteredVoiceFrames += s.voices[slot].words[s.voices[slot].bank] >> 30 & 1;
#endif
		renderVoice(s, s.voices[slot], sources[slot], bit, mix);
	}
#if defined(BMSX_DIAGNOSTIC_APU)
	DiagnosticAudioBlock timer(timing.outputNs);
#endif
	s.dac = renderEffects(s.effects, s.sampleRam.data(), mix.dryL, mix.dryR,
		mix.sendAL, mix.sendAR, mix.sendBL, mix.sendBR);
}

} // namespace bmsx
