import type { ProgramDataObject } from 'bmsx-sdk/toolchain/ts/lua/compiler/program_object';
import type { RomAsset } from './assets';
import { buildAudioDataObjects } from './audio_object';
import { buildGxDataObjects } from './gx_link';
import { buildPayloadDataObjects } from './payload_object';

/** The data objects the converters make of a ROM's linked assets. */
export function buildRomDataObjects(assets: readonly RomAsset[]): ProgramDataObject[] {
	return [...buildPayloadDataObjects(assets), ...buildAudioDataObjects(assets), ...buildGxDataObjects(assets)];
}
