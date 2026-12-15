#pragma once
#include "machine/devices/audio/voice.h"
#include <bit>

namespace bmsx {

// Combinational merge of the two due prefixes, cleared after each edge.
struct ApuChanges {
	u32 dirty = 0;
	std::array<u32, 32> writes{};
	std::array<u32, 9> actions{};
};

inline void pushRecord(AudioControllerState& s, ApuQueueState& q, u32* words, u32 capacity, u32 value) {
	if (q.count == capacity) {
		++s.registers[26];
		s.registers[9] |= 128;
		return;
	}
	const auto index = ((q.head + q.count) & (capacity - 1)) * 3;
	words[index] = q.time;
	words[index + 1] = q.dest;
	words[index + 2] = value;
	++q.count;
}

inline void publishQueue(AudioControllerState& s, ApuQueueState& q, u32 mask, u32 threshold, u32 irqBit) {
	const auto removed = std::max<i64>(q.purge, q.taken);
	if (removed == 0) return;
	const auto before = q.count;
	q.head = (q.head + removed) & mask;
	q.count -= removed;
	q.taken = 0;
	q.purge = 0;
	if (before > threshold && q.count <= threshold) s.raised |= irqBit;
}

inline void takeRecords(AudioControllerState& s, ApuQueueState& q, u32* words, u32 mask, u32 limit, ApuChanges& changes) {
	const auto number = std::min<i64>(q.count, limit);
	while (q.taken < number) {
		const auto index = ((q.head + q.taken) & mask) * 3;
		const auto delta = toSignedWord(words[index] - u32(s.sampleSequence));
		if (delta > 0) break;
		if (delta < 0) ++s.late;
		++q.taken;
		const auto dest = words[index + 1];
		const auto data = words[index + 2];
		const auto kind = (dest >> 14) & 3;
		if (kind == 0) {
			const auto slot = (dest >> 5) & 31;
			const auto bank = (dest >> 5) & 32;
			const auto word = dest & 31;
			if (word > 25) continue;
			auto& v = s.voices[slot];
			v.words[bank + word] = data;
			if (bank == v.bank && (s.active & (1u << slot))) {
				changes.dirty |= 1u << slot;
				changes.writes[slot] |= 1u << word;
			}
		} else if (kind == 1 && (dest & 63) < 17) {
			s.effects.registers[dest & 63] = data;
		} else if (kind == 2 && (dest & 63) < 9) {
			changes.actions[dest & 63] |= data;
			changes.dirty |= data;
		}
	}
}

inline void applyRecords(AudioControllerState& s, Memory& memory, ApuSource* sources, ApuChanges& changes) {
	const auto& a = changes.actions;
	u32 dirty = changes.dirty;
	while (dirty != 0) {
		const auto slot = 31 - std::countl_zero(dirty);
		const auto bit = 1u << slot;
		dirty ^= bit;
		auto& v = s.voices[slot];
		auto& source = sources[slot];
		const auto writes = changes.writes[slot];
		changes.writes[slot] = 0;
		if (a[3] & bit) {
			s.active &= ~bit;
			s.paused &= ~bit;
			continue;
		}
		const auto on = ((a[0] | a[1]) & bit) != 0;
		if (on) {
			s.active |= bit;
			s.paused &= ~bit;
			v.bank = (a[1] & bit) ? 32 : 0;
			v.level = 0;
			v.stage = 1;
			v.exitLoop = 0;
			v.z1 = 0;
			v.z2 = 0;
			v.step = toSignedWord(v.words[v.bank + 6]);
			v.gain = toSignedWord(v.words[v.bank + 9]);
			v.fadeLeft = 0;
			seekVoice(v);
		} else if (s.active & bit) {
			if (writes & (1 << 6)) v.step = toSignedWord(v.words[v.bank + 6]);
			if (writes & (1 << 9)) v.gain = toSignedWord(v.words[v.bank + 9]);
		} else continue;
		// FADE is a stop action below ON and OFF. RAMP can accompany
		// a start, seek, pause or release without changing the voice gate.
		const bool stopFade = !on && !(a[2] & bit) && (a[7] & bit);
		if (stopFade || (a[8] & bit)) {
			configureFade(v, v.words[v.bank + 20], !stopFade);
			if (stopFade && !v.fadeLeft) {
				s.active &= ~bit;
				s.paused &= ~bit;
				continue;
			}
		} else if (v.fadeLeft && ((writes & (1 << 9)) || (v.fadeToTarget && (writes & (1 << 18))))) {
			// Recompute the slope, not the deadline.
			configureFade(v, v.fadeLeft, v.fadeToTarget);
		}
		if (!on && !stopFade) {
			if (a[2] & bit) {
				v.stage = 4;
				if (v.words[v.bank + 0] & (1 << 29)) v.exitLoop = 1;
			} else if (a[6] & bit) seekVoice(v);
			else if (a[4] & bit) s.paused |= bit;
			else if (a[5] & bit) s.paused &= ~bit;
		}
		if (on || (writes & ((1 << 23) | 3))) {
			if (!bindSource(memory, s.sampleRam.data(), v, source, false)) {
				s.apuFaultCode = 0x102;
				s.apuFaultDetail = source.address;
				s.active &= ~bit;
				s.paused &= ~bit;
			}
		} else if (writes & ((1 << 6) | (1 << 19))) configureRate(v, source);
	}
	changes.dirty = 0;
	changes.actions.fill(0);
}

} // namespace bmsx
