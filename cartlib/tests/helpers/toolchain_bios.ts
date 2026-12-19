import { readFileSync } from 'node:fs';
import { toolchainBios } from 'bmsx/scripts/rompacker/system_build';
import { readBlua32BiosImports } from 'bmsx/toolchain/ts/rompack/blua32_bios_imports';

/** A cart links against the toolchain's BIOS, as cartlib's build does. */
export const TOOLCHAIN_BIOS_IMPORTS = readBlua32BiosImports(readFileSync(toolchainBios(true)));
