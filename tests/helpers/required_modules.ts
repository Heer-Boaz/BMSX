import { readdirSync, readFileSync } from 'node:fs';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { collectLuaModuleDependencies } from '../../toolchain/ts/lua/compiler/module_graph';
import type { LuaChunk } from '../../toolchain/ts/lua/syntax/ast';
import { BLUA32_FIRMWARE_MODULE_SOURCE } from '../../toolchain/ts/rompack/blua32_firmware_module';
import { GX_DISPLAY_PRESET_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_display_preset_module';
import { GX_REGISTER_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_register_module';
import {
	BLUA32_FIRMWARE_MODULE_PATH, GX_DISPLAY_PRESET_MODULE_PATH, GX_REGISTER_MODULE_PATH, SYSTEM_ASSET_SYMBOL_MODULE_PATH,
} from '../../toolchain/ts/rompack/generated_modules';

export type SourceModule = { path: string; source: string; chunk: LuaChunk };
type SuppliedModules = readonly { path: string; source: string }[];

const luaFiles = (directory: string, prefix: string) => readdirSync(directory, { recursive: true, encoding: 'utf8' })
	.filter(file => file.endsWith('.lua')).map(file => [prefix + file.slice(0, -4), `${directory}/${file}`] as const);
// The modules a build writes from the machine specification, for the BIOS and for every cart.
const GX_MODULES = [[GX_DISPLAY_PRESET_MODULE_PATH, GX_DISPLAY_PRESET_MODULE_SOURCE], [GX_REGISTER_MODULE_PATH, GX_REGISTER_MODULE_SOURCE]] as const;
const BIOS_FILES = new Map(luaFiles('machine/bios', ''));
// The BIOS build writes the system asset symbols from its textures: a valid texture record stands for them.
const BIOS_GENERATED = new Map<string, string>([[BLUA32_FIRMWARE_MODULE_PATH, BLUA32_FIRMWARE_MODULE_SOURCE], ...GX_MODULES,
	[SYSTEM_ASSET_SYMBOL_MODULE_PATH, `module<const>
rodata texture: word[3] = { 0xa0000000, 0x02d002c0, 0x00fc0140 }
return { bin_gx_system_texture_addr = texture }`]]);
const CARTLIB_FILES = new Map(luaFiles('cartlib', 'cartlib/'));
const CART_GENERATED = new Map<string, string>(GX_MODULES);

/**
 * Follow require from the entries and root paths, as a build does. A supplied module
 * replaces the file or generated module of its path.
 */
function requiredModules(files: ReadonlyMap<string, string>, generated: ReadonlyMap<string, string>,
	entries: readonly LuaChunk[], roots: readonly string[], supplied: SuppliedModules): SourceModule[] {
	const sources = new Map(supplied.map(module => [module.path, module.source]));
	const paths = new Set([...files.keys(), ...generated.keys(), ...sources.keys()]);
	const queue: string[] = [], queued = new Set<string>();
	const enqueue = (path: string) => { if (!queued.has(path)) { queued.add(path); queue.push(path); } };
	for (const entry of entries) collectLuaModuleDependencies(entry, paths).forEach(dependency => enqueue(dependency.path));
	roots.forEach(enqueue);
	const modules: SourceModule[] = [];
	for (let index = 0; index < queue.length; index += 1) {
		const path = queue[index];
		const source = sources.get(path) ?? generated.get(path) ?? readFileSync(files.get(path)!, 'utf8');
		const { chunk } = parseLuaChunk(source, path);
		modules.push({ path, source, chunk });
		collectLuaModuleDependencies(chunk, paths).forEach(dependency => enqueue(dependency.path));
	}
	return modules;
}

/** The modules a system program needs, from machine/bios. */
export function biosModules(entries: readonly LuaChunk[], supplied: SuppliedModules = [], roots: readonly string[] = []): SourceModule[] {
	return requiredModules(BIOS_FILES, BIOS_GENERATED, entries, roots, supplied);
}

/** The modules a cart needs, from cartlib. */
export function cartlibModules(entries: readonly LuaChunk[], supplied: SuppliedModules = []): SourceModule[] {
	return requiredModules(CARTLIB_FILES, CART_GENERATED, entries, [], supplied);
}
