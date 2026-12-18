import { writeLE32 } from '../../machine/ts/common/endian';
import type { ProgramDataObject, ProgramRodataSymbol, ProgramStorageReloc } from '../../toolchain/ts/lua/compiler/program_object';
import { romAssetPayloadSymbolName, romAssetSymbolName } from './asset_symbols';
import type { RomAsset } from './assets';
import { ROM_ASSET_SYMBOL_MODULE_PATH } from '../../toolchain/ts/rompack/generated_modules';

// The records cartlib/audio/voices.lua declares, word for word: rom_audio,
// rom_sample and rom_score. A sound's symbol names its rom_audio record.
const AUDIO_WORDS = 3;
const SAMPLE_WORDS = 11;
const SCORE_WORDS = 10;
const BADP_ALIGNMENT = 16;
// A score without a loop: period, numerator, denominator.
const NO_LOOP = [0, 0, 1] as const;

type AudioObjectWriter = {
	byteCount: number;
	symbols: ProgramRodataSymbol[];
	relocs: ProgramStorageReloc[];
};

function reserve(writer: AudioObjectWriter, name: string, byteCount: number, alignment: number): number {
	const offset = (writer.byteCount + alignment - 1) & ~(alignment - 1);
	writer.byteCount = offset + byteCount;
	writer.symbols.push({ name, offset, byteCount, alignment });
	return writer.symbols.length - 1;
}

/** One rodata object holding every sound of a ROM: records and payloads, linked into the program image. None without sounds. */
export function buildAudioDataObjects(assets: readonly RomAsset[]): ProgramDataObject[] {
	const sounds = assets.filter(asset => asset.type === 'audio');
	if (sounds.length === 0) return [];
	const writer: AudioObjectWriter = { byteCount: 0, symbols: [], relocs: [] };
	const words: { symbolIndex: number; values: number[] }[] = [];
	const pointer = (from: number, word: number, symbolIndex: number) => {
		writer.relocs.push({ kind: 'rodata_addr', section: '.rodata', byteOffset: writer.symbols[from].offset + word * 4, symbolIndex, addend: 0 });
	};
	const payloads: { symbolIndex: number; buffer: Uint8Array }[] = [];
	for (const asset of sounds) {
		const name = romAssetSymbolName('audio', asset.resid);
		const record = reserve(writer, name, AUDIO_WORDS * 4, 4);
		const payload = reserve(writer, romAssetPayloadSymbolName('audio', asset.resid), asset.buffer!.byteLength, asset.audiometa?.format === 'badp' ? BADP_ALIGNMENT : 4);
		payloads.push({ symbolIndex: payload, buffer: asset.buffer! });
		const score = asset.scoremeta;
		if (score !== undefined) {
			const scoreRecord = reserve(writer, `${name}.score`, SCORE_WORDS * 4, 4);
			const [period, numerator, denominator] = score.loop === undefined ? NO_LOOP : score.loop;
			words.push({ symbolIndex: record, values: [score.priority, 0, 0] });
			pointer(record, 2, scoreRecord);
			words.push({ symbolIndex: scoreRecord, values: [0, score.notes, score.fade, 0, 0, score.hz, score.release, period, numerator, denominator] });
			pointer(scoreRecord, 0, payload);
			const range = { path: asset.source_path!, start: { line: 1, column: 1 }, end: { line: 1, column: 1 } };
			for (const [word, bank] of [[3, score.waves], [4, score.instruments]] as const) {
				writer.relocs.push({ kind: 'word', section: '.rodata', byteOffset: writer.symbols[scoreRecord].offset + word * 4,
					modulePath: ROM_ASSET_SYMBOL_MODULE_PATH,
					expression: { kind: 'export', exportPath: romAssetSymbolName('bin', bank), value: { kind: 'integer', word: 0 }, range }, range });
			}
		} else {
			const audio = asset.audiometa!;
			const sample = reserve(writer, `${name}.sample`, SAMPLE_WORDS * 4, 4);
			words.push({ symbolIndex: record, values: [audio.priority, 0, 0] });
			pointer(record, 1, sample);
			words.push({ symbolIndex: sample, values: [0, asset.buffer!.byteLength, audio.frames, audio.sampleRate, audio.channels, audio.planeBytes,
				audio.format === 'badp' ? 1 : 0, audio.loopStartFrame, audio.loopEndFrame, audio.loopLeft, audio.loopRight] });
			pointer(sample, 0, payload);
		}
	}
	const bytes = new Uint8Array(writer.byteCount);
	for (const { symbolIndex, values } of words) {
		const offset = writer.symbols[symbolIndex].offset;
		for (let index = 0; index < values.length; index += 1) writeLE32(bytes, offset + index * 4, values[index]);
	}
	for (const { symbolIndex, buffer } of payloads) bytes.set(buffer, writer.symbols[symbolIndex].offset);
	return [{ rodata: { bytes, symbols: writer.symbols }, data: { bytes: new Uint8Array(0), symbols: [] }, storageRelocs: writer.relocs }];
}
