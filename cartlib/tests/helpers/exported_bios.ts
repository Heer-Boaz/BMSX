import { readFileSync } from 'node:fs';
import { readBlua32BiosImports } from '../../../toolchain/ts/rompack/blua32_bios_imports';

/** A cart links against an exported BIOS build, as cartlib's build does; the suite builds it first. */
export const EXPORTED_BIOS_IMPORTS = readBlua32BiosImports(readFileSync('dist/system/bmsx-bios.debug.rom'));
