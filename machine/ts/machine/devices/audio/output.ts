import { toSignedWord } from '../../common/numeric';
import type { Memory } from '../../memory/memory';
import { ApuChanges, applyRecords, takeRecords } from './command_fifo';
import { publishEffects, renderEffects } from './effects';
import { renderBlock } from './voice_block';
import { ApuOutputRing } from './output_ring';
import type { AudioControllerState } from './save_state';
import { ApuMix, ApuSource, bindSource, loopEnd, loopStart, publishVoice, renderVoice } from './voice';

export class ApuOutputMixer {
	public readonly outputRing = new ApuOutputRing();
	private readonly sources = Array.from({ length: 32 }, () => new ApuSource());
	private readonly changes = new ApuChanges();
	private readonly mix = new ApuMix();

	public rebind(s: AudioControllerState, memory: Memory): void {
		for (let slot = 0; slot < 32; ++slot) {
			if (s.active & (1 << slot)) {
				bindSource(memory, s.sampleRam, s.voices[slot], this.sources[slot], true);
			}
		}
	}

	// Stop before a command, interrupt, changing parameter or possible END.
	// PCM loops contained in the source can turn inside their own channel buffer.
	public steadyFrames(s: AudioControllerState, frames: number): number {
		let count = Math.min(frames, this.mix.samples.length);
		const now = s.sampleSequence >>> 0;
		if (s.music.count) count = Math.min(count, toSignedWord(s.musicWords[3 * s.music.head] - now));
		if (s.live.count) count = Math.min(count, toSignedWord(s.liveWords[3 * s.live.head] - now));
		if (s.alarmArmed) count = Math.min(count, toSignedWord(s.registers[12] - now));
		if (count < 2) return 1;
		let active = s.active & ~s.paused;
		while (active) {
			const slot = 31 - Math.clz32(active & -active);
			active &= active - 1;
			const v = s.voices[slot];
			const src = this.sources[slot];
			const w = v.words;
			const b = v.bank;
			if (v.stage !== 3 || v.position < 0 || (w[b + 23] & 64) || (!src.rom && (s.effects.registers[16] & 3))
				|| ((w[b + 8] & 65535) && v.step !== toSignedWord(w[b + 7]))) return 1;
			if (v.fadeLeft) {
				// Only a stop fade needs the END edge; a ramp can finish in the block.
				count = Math.min(count, v.fadeLeft - (v.fadeToTarget ? 0 : 1));
				if (count < 2) return 1;
			}
			let end = w[b + 1] * 65536;
			const mode = (w[b] >>> 27) & 3;
			if (src.stepQ16 < 0 || src.stepRest < 0) {
				// A reversed one-shot runs down to the start of its source.
				if (v.reflected || v.position >= end || (!v.exitLoop && (mode === 1 || mode === 2))) return 1;
				const stride = (src.stepRest ? 1 : 0) - src.stepQ16;
				if (count * stride > v.position) {
					count = Math.trunc(v.position / stride);
					if (count < 2) return 1;
				}
				continue;
			}
			const stride = src.stepQ16 + (src.stepRest ? 1 : 0);
			if (!v.exitLoop && (mode === 1 || mode === 2)) {
				const high = loopEnd(v, src);
				// Wrap excludes the upper endpoint; ping-pong can land on it.
				if (!src.badp && v.position < end && (mode === 1 ? high <= end : high < end)
					&& loopStart(v, src) < high && count * stride <= 0xffff0000) continue;
				end = Math.min(end, high);
			}
			if (v.reflected) return 1;
			const room = Math.min(end - v.position - 65536, 0xffff0000);
			if (room <= 0) return 1;
			if (count * stride > room) {
				count = Math.trunc(room / stride);
				if (count < 2) return 1;
			}
		}
		return count;
	}

	public publish(s: AudioControllerState): void {
		const r = s.registers;
		if (s.sampleSequence !== 0) {
			this.outputRing.writeFrame(s.dac, s.sampleSequence - 1);
			if (s.effects.registers[16] & 3) publishEffects(s.effects, s.sampleRam);
		}
		if (s.late) {
			r[25] += s.late;
			s.raised |= 64;
			s.late = 0;
		}
		let active = s.active;
		while (active !== 0) {
			const slot = 31 - Math.clz32(active);
			const bit = 1 << slot;
			active ^= bit;
			const v = s.voices[slot];
			publishVoice(v);
			if (s.ended & bit) {
				v.endTag = v.words[v.bank + 17];
				v.endTime = (s.sampleSequence - 1) >>> 0;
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

	public render(s: AudioControllerState, memory: Memory, frames: number): number {
		s.ended = 0;
		s.marked = 0;
		const count = frames > 1 && !s.transfer.mode ? this.steadyFrames(s, frames) : 1;
		if (count === 1 && (s.music.count || s.live.count)) {
			const changes = this.changes;
			if (s.music.count) takeRecords(s, s.music, s.musicWords, 255, 48, changes);
			if (s.live.count) takeRecords(s, s.live, s.liveWords, 31, 16, changes);
			if (changes.dirty) applyRecords(s, memory, this.sources, changes);
		}
		if (count > 1) s.raised = s.newEnd = s.newMark = 0;
		let active = s.active & ~s.paused;
		if (!active && !(s.effects.registers[16] & 3)) {
			// Silence still occupies the output ring. Leave the last DAC frame pending.
			s.dac = 0;
			for (let n = 1; n < count; ++n) this.outputRing.writeFrame(0, s.sampleSequence + n - 1);
			return count;
		}
		if (count > 1) {
			renderBlock(s, this.sources, this.mix, this.outputRing, count);
			return count;
		}
		const mix = this.mix;
		mix.dry[0] = mix.dry[1] = 0;
		mix.a[0] = mix.a[1] = 0;
		mix.b[0] = mix.b[1] = 0;
		while (active !== 0) {
			const slot = 31 - Math.clz32(active);
			const bit = 1 << slot;
			active ^= bit;
			renderVoice(s, s.voices[slot], this.sources[slot], bit, mix);
		}
		s.dac = renderEffects(s.effects, s.sampleRam, mix.dry[0], mix.dry[1],
			mix.a[0], mix.a[1], mix.b[0], mix.b[1]);
		return 1;
	}
}
