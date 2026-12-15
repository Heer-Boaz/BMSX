import { toSignedWord } from '../../common/numeric';
import type { Memory } from '../../memory/memory';
import type { AudioControllerState, ApuQueueState } from './save_state';
import { bindSource, configureFade, configureRate, seekVoice, type ApuSource } from './voice';

// Combinational merge of the two due prefixes, cleared after each edge.
export class ApuChanges {
	public dirty = 0;
	public readonly writes = new Uint32Array(32);
	public readonly actions = new Uint32Array(9);
}

export function pushRecord(s: AudioControllerState, q: ApuQueueState, words: Uint32Array, capacity: number, value: number): void {
	if (q.count === capacity) {
		++s.registers[26];
		s.registers[9] |= 128;
		return;
	}
	const index = ((q.head + q.count) & (capacity - 1)) * 3;
	words[index] = q.time;
	words[index + 1] = q.dest;
	words[index + 2] = value;
	++q.count;
}

export function publishQueue(s: AudioControllerState, q: ApuQueueState, mask: number, threshold: number, irqBit: number): void {
	const removed = Math.max(q.purge, q.taken);
	if (removed === 0) return;
	const before = q.count;
	q.head = (q.head + removed) & mask;
	q.count -= removed;
	q.taken = 0;
	q.purge = 0;
	if (before > threshold && q.count <= threshold) s.raised |= irqBit;
}

export function takeRecords(s: AudioControllerState, q: ApuQueueState, words: Uint32Array, mask: number, limit: number, changes: ApuChanges): void {
	const number = Math.min(q.count, limit);
	while (q.taken < number) {
		const index = ((q.head + q.taken) & mask) * 3;
		const delta = toSignedWord(words[index] - s.sampleSequence);
		if (delta > 0) break;
		if (delta < 0) ++s.late;
		++q.taken;
		const dest = words[index + 1];
		const data = words[index + 2];
		const kind = (dest >>> 14) & 3;
		if (kind === 0) {
			const slot = (dest >>> 5) & 31;
			const bank = (dest >>> 5) & 32;
			const word = dest & 31;
			if (word > 25) continue;
			const v = s.voices[slot];
			v.words[bank + word] = data;
			if (bank === v.bank && (s.active & (1 << slot))) {
				changes.dirty |= 1 << slot;
				changes.writes[slot] |= 1 << word;
			}
		} else if (kind === 1 && (dest & 63) < 17) {
			s.effects.registers[dest & 63] = data;
		} else if (kind === 2 && (dest & 63) < 9) {
			changes.actions[dest & 63] |= data;
			changes.dirty |= data;
		}
	}
}

export function applyRecords(s: AudioControllerState, memory: Memory, sources: ApuSource[], changes: ApuChanges): void {
	const a = changes.actions;
	let dirty = changes.dirty;
	while (dirty !== 0) {
		const slot = 31 - Math.clz32(dirty);
		const bit = 1 << slot;
		dirty ^= bit;
		const v = s.voices[slot];
		const source = sources[slot];
		const writes = changes.writes[slot];
		changes.writes[slot] = 0;
		if (a[3] & bit) {
			s.active &= ~bit;
			s.paused &= ~bit;
			continue;
		}
		const on = ((a[0] | a[1]) & bit) !== 0;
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
		const stopFade = !on && !(a[2] & bit) && (a[7] & bit) !== 0;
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
			if (!bindSource(memory, s.sampleRam, v, source, false)) {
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
