import type { ProgramDataObject } from '../lua/compiler/program_object';
import type { RomAsset } from './assets';
import { buildAudioDataObjects } from './audio_object';
import { buildGxDataObjects } from './gx_link';

/** The data objects the converters make of a ROM's linked assets. */
export function buildRomDataObjects(assets: readonly RomAsset[]): ProgramDataObject[] {
	return [...buildAudioDataObjects(assets), ...buildGxDataObjects(assets)];
}
