import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { ApuSource, bindSource } from 'bmsx-machine/machine/devices/audio/voice';
import { lowSignedHalfword, highSignedHalfword } from 'bmsx-machine/machine/common/numeric';
import { APU_SAMPLE_RAM_BYTES, APU_SLOT_COUNT } from 'bmsx-spec/audio/apu';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from 'bmsx-spec/bmsx/memory_map';
import type { RomAsset } from 'cartlib/tools/assets';
import type { RuntimeSourceState } from './sources';

const SOURCE_FORMATS = ['pcm8', 'pcm16', 'square', 'pcm8-signed'] as const;

export type InspectedAudioAsset = { readonly rom: 'system' | 'cartridge'; readonly type: string; readonly id: string; readonly offset: number };
export type InspectedAudioVoice = {
	readonly slot: number;
	readonly paused: boolean;
	/** The loop the voice runs now: its mode bits, the kind the APU makes of them, its bounds in source frames, and whether a stop with exit left it. */
	readonly loop: { readonly modeBits: number; readonly kind: 'none' | 'forward' | 'ping-pong'; readonly start: number; readonly end: number; readonly exited: boolean };
	/** A square wave reads no memory; a sample voice reads ROM or sample RAM. */
	readonly source: { readonly kind: 'square' }
		| { readonly kind: 'sample'; readonly memory: 'rom' | 'sample-ram'; readonly address: number; readonly format: 'badp' | typeof SOURCE_FORMATS[number];
			readonly inRange: boolean; readonly asset?: InspectedAudioAsset;
			/** Sample RAM only: the byte the APU reads from, the address masked to sample RAM; reads wrap within it. */
			readonly ramOffset?: number };
	readonly frames: number;
	readonly position: number;
	readonly rateStepQ16: number;
	readonly sampleRateHz: number;
	readonly gainQ12: number;
	readonly panQ14: { readonly left: number; readonly right: number };
};

/**
 * The APU as the machine holds it now, read through its save-state capture: the
 * voices that play, where their samples are, and which ROM asset that is. A capture
 * catches the APU up to the current cycle, as any register read does; it starts no
 * observation and keeps no history.
 */
export class RuntimeAudioInspection {
	// The capture copies sample RAM into a buffer; one is kept for every inspection.
	private sampleRam: Uint8Array | undefined;

	public constructor(private readonly runtime: Runtime, private readonly sources: RuntimeSourceState) {}

	public inspect() {
		const machine = this.runtime.machine;
		const state = machine.audioController.captureState(this.sampleRam ??= new Uint8Array(APU_SAMPLE_RAM_BYTES));
		const voices: InspectedAudioVoice[] = [];
		for (let slot = 0; slot < APU_SLOT_COUNT; slot += 1) {
			if ((state.active & (1 << slot)) === 0) continue;
			const voice = state.voices[slot], words = voice.words, bank = voice.bank;
			// The machine's own decoding of the voice words, applied to the captured copy.
			const bound = new ApuSource();
			const inRange = bindSource(machine.memory, state.sampleRam, voice, bound, true);
			const square = !bound.badp && bound.format === 2;
			// As the mixer reads them: PCM bounds have a fraction, BADP bounds do not; an empty range or an exit plays through.
			const start = words[bank + 3] + (bound.badp ? 0 : ((words[bank + 21] >>> 16) & 4095) / 4096);
			const end = words[bank + 4] + (bound.badp ? 0 : (words[bank + 22] & 4095) / 4096);
			const modeBits = (words[bank] >>> 27) & 3, running = start < end && voice.exitLoop === 0;
			const kind = !running ? 'none' : modeBits === 1 ? 'forward' : modeBits === 2 && !bound.badp ? 'ping-pong' : 'none';
			voices.push({
				slot, paused: (state.paused & (1 << slot)) !== 0, loop: { modeBits, kind, start, end, exited: voice.exitLoop !== 0 },
				source: square ? { kind: 'square' } : {
					kind: 'sample', memory: bound.rom ? 'rom' : 'sample-ram', address: bound.address >>> 0,
					format: bound.badp ? 'badp' : SOURCE_FORMATS[bound.format], inRange,
					asset: bound.rom ? this.assetAt(bound.address >>> 0) : undefined, ramOffset: bound.rom ? undefined : bound.offset,
				},
				frames: words[bank + 1], position: voice.position / 65536,
				rateStepQ16: voice.step, sampleRateHz: words[bank + 19], gainQ12: voice.gain,
				panQ14: { left: lowSignedHalfword(words[bank + 10]), right: highSignedHalfword(words[bank + 10]) },
			});
		}
		return { cycles: machine.scheduler.currentNowCycles(), sampleSequence: state.sampleSequence, voices,
			queues: { music: state.music.count, live: state.live.count } };
	}

	/** The narrowest installed asset that holds the address. The program image holds linked payloads too, so it never names one. */
	private assetAt(address: number): InspectedAudioAsset | undefined {
		const cartridge = this.sources.cartridge;
		const layers: [InspectedAudioAsset['rom'], number, readonly RomAsset[]][] = [['system', SYSTEM_ROM_BASE, this.sources.systemRom.index.entries]];
		if (cartridge !== null) layers.push(['cartridge', CART_ROM_BASE, cartridge.rom.index.entries]);
		let found: InspectedAudioAsset | undefined, size = Infinity;
		for (const [rom, base, entries] of layers) {
			const offset = address - base;
			for (const entry of entries) {
				if (entry.type === 'code' || entry.type === 'lua' || entry.start === undefined || entry.end === undefined) continue;
				if (offset < entry.start || offset >= entry.end || entry.end - entry.start >= size) continue;
				size = entry.end - entry.start;
				found = { rom, type: entry.type, id: entry.resid, offset: offset - entry.start };
			}
		}
		return found;
	}
}
