import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { collectLuaModuleDependencyClosure } from '../../toolchain/ts/lua/compiler/module_graph';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import type { LuaChunk } from '../../toolchain/ts/lua/syntax/ast';
import type { RomLuaLibrary } from '../../toolchain/ts/rompack/rom_index';
import type { RomBuildInputs } from './build_inputs';
import { collectCartSourceFiles } from './cart_source_files';

/** A cart's Lua libraries and every Lua file in them, by module name. */
export type LuaLibraryFiles = {
	libraries: readonly RomLuaLibrary[];
	modules: ReadonlyMap<string, string>;
};

export type LuaLibrarySources = {
	libraries: readonly RomLuaLibrary[];
	program: readonly string[];
	sourceOnly: ReadonlySet<string>;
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

/** Every Lua file of the libraries, by module name. All are inputs of a build; its link takes those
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

/** The library modules the program and the debug scenarios reach through literal imports. A debug
 * scenario can share a module with gameplay but never promote a test-only dependency. */
export function selectLuaLibraries(inputs: RomBuildInputs, program: readonly string[], scenarios: readonly string[]): LuaLibrarySources {
	const { libraries, modules } = inputs.libraries!;
	const chunks = new Map<string, LuaChunk>();
	const parse = (path: string) => {
		let chunk = chunks.get(path);
		if (!chunk) {
			chunk = parseLuaChunk(inputs.files.get(resolve(path))!.text, path).chunk;
			chunks.set(path, chunk);
		}
		return chunk;
	};
	const load = (name: string) => parse(modules.get(name)!);
	const dependencies = (roots: readonly string[]) =>
		collectLuaModuleDependencyClosure(roots.map(parse), modules, load).map(name => resolve(modules.get(name)!));
	const linked = new Set(dependencies(program));
	const sourceOnly = new Set(dependencies(scenarios));
	for (const file of linked) sourceOnly.delete(file);
	return { libraries, program: [...linked], sourceOnly };
}
