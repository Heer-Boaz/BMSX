import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import type { RomLuaLibrary } from '../../toolchain/ts/rompack/rom_index';
import { collectCartSourceFiles } from './cart_source_files';

/** A cart's Lua libraries and every program source in them, by module name. */
export type LuaLibraryFiles = {
	libraries: readonly RomLuaLibrary[];
	modules: ReadonlyMap<string, string>;
};

/** A cart's Lua libraries are the packages its package.json lists as dependencies. */
export function readCartLuaLibraries(projectRoot: string): RomLuaLibrary[] {
	const manifest = join(resolve(projectRoot), 'package.json');
	if (!existsSync(manifest)) return [];
	const { dependencies } = JSON.parse(readFileSync(manifest, 'utf8')) as { dependencies?: Record<string, string> };
	if (dependencies === undefined) return [];
	const packages = createRequire(manifest);
	return Object.keys(dependencies).map(name => ({ name,
		path: relative(process.cwd(), dirname(packages.resolve(`${name}/package.json`))).split(sep).join('/') }));
}

/** Every program source of the libraries, by module name. All are inputs of a build; its link takes those
 * the program reaches. */
export function indexLuaLibraries(libraries: readonly RomLuaLibrary[]): LuaLibraryFiles {
	const modules = new Map<string, string>();
	for (const library of libraries) {
		for (const path of collectCartSourceFiles([library.path])) {
			modules.set(toLuaModulePath(posix.join(library.name, relative(library.path, path).split(sep).join('/'))), path);
		}
	}
	return { libraries, modules };
}
