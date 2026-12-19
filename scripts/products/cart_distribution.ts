import { basename, dirname, join } from 'node:path';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';

/** A cart build as the toolchain exports it: `<cart>.rom`, the files attached to it under `<cart>/`
 * and the BIOS it links against under `system/`. Deployment reads nothing else. */
export type CartDistribution = { target: string; debug: boolean; rom: string; system: string; attachments: string };

export function cartDistribution(rom: string): CartDistribution {
	const debug = rom.endsWith('.debug.rom'), directory = dirname(rom), target = basename(rom, debug ? '.debug.rom' : '.rom');
	return { target, debug, rom, system: join(directory, 'system', `${SYSTEM_ROM_NAME}${debug ? '.debug' : ''}.rom`), attachments: join(directory, target) };
}
