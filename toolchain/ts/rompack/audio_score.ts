import { writeLE32 } from '../../../machine/ts/common/endian';

// Times are absolute stereo frames at the APU clock. The loop retains
// its fractional frame so repeated bars do not drift from the score.
export type AudioScore = {
	waves: string;
	instruments: string;
	hz: number;
	priority: number;
	release: number;
	loop?: [period: number, numerator: number, denominator: number];
	notes: [time: number, instrument: number, gate: number, gain: number, levels: number][];
	fade?: [time: number, gain: number][];
};

export type ScoreMeta = Omit<AudioScore, 'notes' | 'fade'> & { notes: number; fade: number };

export function packAudioScore({ notes, fade = [], ...bank }: AudioScore) {
	const buffer = new Uint8Array(20 * notes.length + 8 * fade.length);
	let at = 0;
	// Equal deadlines keep authored order. Only packed words reach the guest.
	notes.sort((a, b) => a[0] - b[0]);
	for (const note of notes) {
		for (const word of note) {
			writeLE32(buffer, at, word);
			at += 4;
		}
	}
	for (const point of fade) {
		writeLE32(buffer, at, point[0]);
		writeLE32(buffer, at + 4, point[1]);
		at += 8;
	}
	return { buffer, scoremeta: { ...bank, notes: notes.length, fade: fade.length } };
}
