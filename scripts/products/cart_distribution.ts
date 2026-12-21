import { basename, dirname, join } from 'node:path';
import { romCompanion } from '../../toolchain/ts/rompack/build_manifest';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';

/** A cart build as the toolchain exports it: `<cart>.rom`, the files attached to it in its companion
 * folder and the BIOS it links against under `system/`. Deployment reads nothing else. */
export type CartDistribution = { target: string; rom: string; system: string; attachments: string };

export function cartDistribution(rom: string): CartDistribution {
	return { target: basename(rom, '.rom'), rom, system: join(dirname(rom), 'system', `${SYSTEM_ROM_NAME}.rom`), attachments: romCompanion(rom) };
}
