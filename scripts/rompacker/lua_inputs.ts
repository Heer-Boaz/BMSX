import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import type { RomLuaLibrary } from '../../toolchain/ts/rompack/rom_index';
import { collectCartSourceFiles } from './cart_source_files';

/** What a dependency does before the link: `program` is run as `<program> <project> <output> [--verbose]` and
 * writes the Lua sources and object files to link into `<output>/link`, and the files to publish beside the ROM
 * into `<output>/attach`. A package names it in its package.json as `"bmsx": { "build": "<program>" }`. */
export type DependencyBuild = { name: string; program: string };

/** The packages a cart's package.json lists as dependencies, each from one folder for the whole build: its
 * Lua library and its own build come from the same package. One of them can bring a build. */
export type CartDependencies = { libraries: readonly RomLuaLibrary[]; build?: DependencyBuild };

/** Resolve the cart's dependencies: each to the folder `overrides` gives it, else to its installed package. */
export function resolveCartDependencies(projectRoot: string, overrides: ReadonlyMap<string, string>): CartDependencies {
	const manifest = join(resolve(projectRoot), 'package.json');
	const { dependencies = {} } = (existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : {}) as { dependencies?: Record<string, string> };
	for (const name of overrides.keys()) {
		if (!Object.hasOwn(dependencies, name)) throw new Error(`Cannot override ${name}: it is no dependency in ${manifest}.`);
	}
	const installed = createRequire(manifest);
	const libraries: RomLuaLibrary[] = [];
	let build: DependencyBuild | undefined;
	for (const name of Object.keys(dependencies)) {
		const folder = overrides.get(name);
		const file = folder === undefined ? installed.resolve(`${name}/package.json`) : resolve(folder, 'package.json');
		if (folder !== undefined && !existsSync(file)) throw new Error(`Cannot override ${name}: there is no ${file}.`);
		const found = JSON.parse(readFileSync(file, 'utf8')) as { name: string; bmsx?: { build: string } };
		if (folder !== undefined && found.name !== name) throw new Error(`Cannot override ${name}: ${file} is the package ${found.name}.`);
		libraries.push({ name, path: relative(process.cwd(), dirname(file)).split(sep).join('/') });
		if (found.bmsx === undefined) continue;
		if (build !== undefined) throw new Error(`Both ${build.name} and ${name} bring a build of their own; a cart can use one.`);
		build = { name, program: join(dirname(file), found.bmsx.build) };
	}
	return { libraries, build };
}

/** A cart's Lua libraries and every program source in them, by module name. */
export type LuaLibraryFiles = {
	libraries: readonly RomLuaLibrary[];
	modules: ReadonlyMap<string, string>;
};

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
