import { readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { readBlua32BiosImports } from '../../../toolchain/ts/rompack/blua32_bios_imports';
import { GX_DISPLAY_PRESET_MODULE_PATH, GX_REGISTER_MODULE_PATH } from '../../../toolchain/ts/rompack/generated_modules';
import { GX_DISPLAY_PRESET_MODULE_SOURCE } from '../../../toolchain/ts/rompack/gx_display_preset_module';
import { GX_REGISTER_MODULE_SOURCE } from '../../../toolchain/ts/rompack/gx_register_module';
import { layoutRomPrefix } from '../../../toolchain/ts/rompack/rom_prefix_layout';
import { linkLuaRom, luaSource, writeLuaRom } from '../../helpers/lua_rom';

// The rewind cart: one bare-metal source, compiled, linked and packaged as a debug build.
async function main() {
	const [directory, bios, source] = process.argv.slice(2);
	const prefix = layoutRomPrefix({ hardware: [{ type: 'rom' }] });
	const built = linkLuaRom([luaSource('entry.lua', await readFile(source, 'utf8'))], {
		dataObjects: [], traceStatements: 'erase', preloadModules: [], domain: 'cart', debug: true, optLevel: 3, prefix,
		ramByteCount: PSX_MACHINE_SPEC.ramBytes, biosImports: readBlua32BiosImports(await readFile(bios)),
		generatedLuaModules: [
			{ path: GX_DISPLAY_PRESET_MODULE_PATH, source: GX_DISPLAY_PRESET_MODULE_SOURCE },
			{ path: GX_REGISTER_MODULE_PATH, source: GX_REGISTER_MODULE_SOURCE },
		],
	});
	await writeLuaRom('cart', built, { debug: true, prefix, outputDirectory: directory });
	await rename(join(directory, 'cart.debug.rom'), join(directory, 'cart.rom'));
}
void main();
