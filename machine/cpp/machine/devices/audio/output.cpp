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

// Stop before a command, interrupt, changing parameter or possible END.
// PCM loops contained in the source can turn inside their own channel buffer.
u32 ApuOutputMixer::steadyFrames(const AudioControllerState& s, i64 frames) const {
	i64 count = std::min<i64>(frames, blockSize);
	const auto now = u32(s.sampleSequence);
	if (s.music.count) count = std::min<i64>(count, toSignedWord(s.musicWords[3 * s.music.head] - now));
	if (s.live.count) count = std::min<i64>(count, toSignedWord(s.liveWords[3 * s.live.head] - now));
	if (s.alarmArmed) count = std::min<i64>(count, toSignedWord(s.registers[12] - now));
	if (count < 2) return 1;
	auto active = s.active & ~s.paused;
	while (active) {
		const auto slot = std::countr_zero(active);
		active &= active - 1;
		const auto& v = s.voices[slot];
		const auto& src = sources[slot];
		const auto* w = v.words.data() + v.bank;
		if (v.stage != 3 || v.position < 0 || (w[23] & 64) || (!src.rom && (s.effects.registers[16] & 3))
			|| ((w[8] & 65535) && v.step != toSignedWord(w[7]))) return 1;
		if (v.fadeLeft) {
			// Only a stop fade needs the END edge; a ramp can finish in the block.
			count = std::min<i64>(count, v.fadeLeft - (v.fadeToTarget ? 0 : 1));
			if (count < 2) return 1;
		}
		auto end = i64(w[1]) << 16;
		const auto mode = (w[0] >> 27) & 3;
		if (src.stepQ16 < 0 || src.stepRest < 0) {
			// A reversed one-shot runs down to the start of its source.
			if (v.reflected || v.position >= end || (!v.exitLoop && (mode == 1 || mode == 2))) return 1;
			const auto stride = (src.stepRest != 0) - src.stepQ16;
			if (count * stride > v.position) {
				count = v.position / stride;
				if (count < 2) return 1;
			}
			continue;
		}
		const auto stride = src.stepQ16 + (src.stepRest != 0);
		if (!v.exitLoop && (mode == 1 || mode == 2)) {
			const auto high = loopEnd(v, src);
			// Wrap excludes the upper endpoint; ping-pong can land on it.
			if (!src.badp && v.position < end && (mode == 1 ? high <= end : high < end)
				&& loopStart(v, src) < high && count * stride <= 0xffff0000u) continue;
			end = std::min(end, high);
		}
		if (v.reflected) return 1;
		const auto room = std::min<i64>(end - v.position - 65536, 0xffff0000u);
		if (room <= 0) return 1;
		if (count * stride > room) {
			count = room / stride;
			if (count < 2) return 1;
		}
	}
	return u32(count);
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
		publishVoice(v);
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
	const auto count = frames > 1 && !s.transfer.mode ? steadyFrames(s, frames) : 1;
	if (count == 1 && (s.music.count || s.live.count)) {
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
	timing.frames += count;
#endif
	if (count > 1) s.raised = s.newEnd = s.newMark = 0;
	u32 active = s.active & ~s.paused;
	if (!active && !(s.effects.registers[16] & 3)) {
		// Silence still occupies the output ring. Leave the last DAC frame pending.
		s.dac = 0;
		for (u32 n = 1; n < count; ++n) outputRing.writeFrame(0, s.sampleSequence + n - 1);
		return count;
	}
	if (count > 1) {
		renderBlock(s, count);
		return count;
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
