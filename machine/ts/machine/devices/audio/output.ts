import type { Memory } from '../../memory/memory';
import { ApuChanges, applyRecords, takeRecords } from './command_fifo';
import { publishEffects, renderEffects } from './effects';
import { ApuOutputRing } from './output_ring';
import type { AudioControllerState } from './save_state';
import { ApuMix, ApuSource, bindSource, renderVoice } from './voice';

export class ApuOutputMixer {
	public readonly outputRing = new ApuOutputRing();
	private readonly sources = Array.from({ length: 32 }, () => new ApuSource());
	private readonly changes = new ApuChanges();
	private readonly mix = new ApuMix();

	public rebind(s: AudioControllerState, memory: Memory): void {
		for (let slot = 0; slot < 32; ++slot) {
			if (s.active & (1 << slot)) {
				bindSource(memory, s.sampleRam, slot, s.voices[slot], this.sources[slot], true);
			}
		}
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
			v.publishedPos = (v.position - (v.position & 65535)) / 65536 >>> 0;
			v.publishedFrac = v.position & 65535;
			v.publishedStep = v.step >>> 0;
			v.publishedEnv = v.level | (v.stage << 24) | (v.reflected << 27);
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

	public render(s: AudioControllerState, memory: Memory): void {
		s.ended = 0;
		s.marked = 0;
		const changes = this.changes;
		if (s.music.count) takeRecords(s, s.music, s.musicWords, 255, 48, changes);
		if (s.live.count) takeRecords(s, s.live, s.liveWords, 31, 16, changes);
		if (changes.dirty) applyRecords(s, memory, this.sources, changes);
		let active = s.active & ~s.paused;
		if (!active && !(s.effects.registers[16] & 3)) {
			s.dac = 0;
			return;
		}
		const mix = this.mix;
		mix.dryL = 0;
		mix.dryR = 0;
		mix.sendAL = 0;
		mix.sendAR = 0;
		mix.sendBL = 0;
		mix.sendBR = 0;
		while (active !== 0) {
			const slot = 31 - Math.clz32(active);
			const bit = 1 << slot;
			active ^= bit;
			renderVoice(s, s.voices[slot], this.sources[slot], bit, mix);
		}
		s.dac = renderEffects(s.effects, s.sampleRam, mix.dryL, mix.dryR,
			mix.sendAL, mix.sendAR, mix.sendBL, mix.sendBR);
	}
}
