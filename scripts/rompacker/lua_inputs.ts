import { relative, resolve } from 'node:path';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { collectLuaModuleDependencyClosure } from '../../toolchain/ts/lua/compiler/module_graph';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import type { LuaChunk } from '../../toolchain/ts/lua/syntax/ast';
import type { RomInputFile } from './build_inputs';

export type LuaLibrarySelection = {
	/** Module name to candidate file. Candidates are not build inputs until reached. */
	modules: ReadonlyMap<string, string>;
	scenarios: readonly string[];
	testRoots: readonly string[];
};

export type LuaLibrarySources = {
	program: readonly string[];
	sourceOnly: ReadonlySet<string>;
};

/** Resolve literal imports while capturing input bytes. A debug scenario can
 * share a module with gameplay but never promote a test-only dependency. */
export function captureLuaLibraries(program: readonly string[], selection: LuaLibrarySelection,
	capture: (path: string) => RomInputFile): LuaLibrarySources {
	const { modules, scenarios, testRoots } = selection;
	const chunks = new Map<string, LuaChunk>();
	const parse = (path: string) => {
		let chunk = chunks.get(path);
		if (!chunk) {
			chunk = parseLuaChunk(capture(path).text, path).chunk;
			chunks.set(path, chunk);
		}
		return chunk;
	};
	const load = (name: string) => parse(modules.get(name)!);
	const dependencies = (roots: readonly string[]) =>
		collectLuaModuleDependencyClosure(roots.map(parse), modules, load).map(name => resolve(modules.get(name)!));
	const linked = new Set(dependencies(program));
	const sourceOnly = new Set<string>();
	for (const file of testRoots) sourceOnly.add(resolve(file));
	for (const file of dependencies([...scenarios, ...testRoots])) sourceOnly.add(file);
	for (const file of linked) sourceOnly.delete(file);
	return { program: [...linked], sourceOnly };
}

export function indexLuaLibraryFiles(paths: readonly string[], root: string): Map<string, string> {
	const modules = new Map<string, string>();
	for (const path of paths) {
		modules.set(toLuaModulePath(relative(root, path)), path);
	}
	return modules;
}
