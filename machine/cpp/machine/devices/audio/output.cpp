#include "machine/devices/audio/output.h"
#include "machine/devices/audio/effects.h"

namespace bmsx {

void ApuOutputMixer::rebind(AudioControllerState& s, Memory& memory) {
	for (u32 slot = 0; slot < 32; ++slot) {
		if (s.active & (1u << slot)) {
			bindSource(memory, s.sampleRam.data(), s.voices[slot], sources[slot], true);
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

u32 ApuOutputMixer::render(AudioControllerState& s, Memory& memory, i64 frames) {
	s.ended = 0;
	s.marked = 0;
	if (frames > 1 && !s.transfer.mode && (s.active & ~s.paused)) {
		const auto count = steadyFrames(s, frames);
		if (count > 1) {
			i64 sum = 0;
			i64 peak = 0;
			auto slots = s.active & ~s.paused;
			while (slots) {
				const auto slot = std::countr_zero(slots);
				slots &= slots - 1;
				const auto& v = s.voices[slot];
				auto& level = levels[slot];
				voiceLevels(level, v, v.gain);
				auto magnitude = std::max(std::abs(level.left), std::abs(level.right));
				// A ramp may grow or cross zero. The two endpoints bound the
				// entire block because the envelope and pan are constant here.
				if (v.fadeLeft && v.fadeToTarget) {
					VoiceLevels target;
					voiceLevels(target, v, toSignedWord(v.words[v.bank + 18]));
					magnitude = std::max({magnitude, std::abs(target.left), std::abs(target.right)});
				}
				sum += magnitude;
				peak = std::max(peak, magnitude);
			}
			// |x| <= 32768. Dry needs 32768 * sum; a send product before
			// shifting needs at most 8 * peak * 32768. No clipping in either path.
			if (sum < 65536 && peak < 8192) renderBlock<i32>(s, count);
			else renderBlock<i64>(s, count);
			return count;
		}
	}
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
		return 1;
	}
	ApuMix frame;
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
		renderVoice(s, s.voices[slot], sources[slot], bit, frame);
	}
#if defined(BMSX_DIAGNOSTIC_APU)
	DiagnosticAudioBlock timer(timing.outputNs);
#endif
	s.dac = renderEffects(s.effects, s.sampleRam.data(), frame.dry[0], frame.dry[1],
		frame.a[0], frame.a[1], frame.b[0], frame.b[1]);
	return 1;
}

} // namespace bmsx
