import { readdirSync, readFileSync } from 'node:fs';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { collectLuaModuleDependencies } from '../../toolchain/ts/lua/compiler/module_graph';
import type { LuaChunk } from '../../toolchain/ts/lua/syntax/ast';
import { BLUA32_FIRMWARE_MODULE_SOURCE } from '../../toolchain/ts/rompack/blua32_firmware_module';
import { GX_DISPLAY_PRESET_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_display_preset_module';
import { GX_REGISTER_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_register_module';
import {
	BLUA32_FIRMWARE_MODULE_PATH, GX_DISPLAY_PRESET_MODULE_PATH, GX_REGISTER_MODULE_PATH,
} from '../../toolchain/ts/rompack/generated_modules';

export type SourceModule = { path: string; source: string; chunk: LuaChunk };
type SuppliedModules = readonly { path: string; source: string }[];

const BIOS_FILES = new Map(readdirSync('machine/bios', { recursive: true, encoding: 'utf8' })
	.filter(file => file.endsWith('.lua')).map(file => [file.slice(0, -4), `machine/bios/${file}`] as const));
// The modules a build writes from the machine specification.
const BIOS_GENERATED = new Map<string, string>([[BLUA32_FIRMWARE_MODULE_PATH, BLUA32_FIRMWARE_MODULE_SOURCE],
	[GX_DISPLAY_PRESET_MODULE_PATH, GX_DISPLAY_PRESET_MODULE_SOURCE], [GX_REGISTER_MODULE_PATH, GX_REGISTER_MODULE_SOURCE]]);

/**
 * The modules a system program needs, from machine/bios: require followed from the entries and
 * root paths, as a build does. A supplied module replaces the file or generated module of its path.
 */
export function biosModules(entries: readonly LuaChunk[], supplied: SuppliedModules = [], roots: readonly string[] = []): SourceModule[] {
	const sources = new Map(supplied.map(module => [module.path, module.source]));
	const paths = new Set([...BIOS_FILES.keys(), ...BIOS_GENERATED.keys(), ...sources.keys()]);
	const queue: string[] = [], queued = new Set<string>();
	const enqueue = (path: string) => { if (!queued.has(path)) { queued.add(path); queue.push(path); } };
	for (const entry of entries) collectLuaModuleDependencies(entry, paths).forEach(dependency => enqueue(dependency.path));
	roots.forEach(enqueue);
	const modules: SourceModule[] = [];
	for (let index = 0; index < queue.length; index += 1) {
		const path = queue[index];
		const source = sources.get(path) ?? BIOS_GENERATED.get(path) ?? readFileSync(BIOS_FILES.get(path)!, 'utf8');
		const { chunk } = parseLuaChunk(source, path);
		modules.push({ path, source, chunk });
		collectLuaModuleDependencies(chunk, paths).forEach(dependency => enqueue(dependency.path));
	}
	return modules;
}
