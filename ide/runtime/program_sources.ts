import { readBlua32CompiledSource, type Blua32CompiledSource } from '../../toolchain/ts/rompack/blua32_sources';
import { collectLuaModuleDependencyClosure } from '../../toolchain/ts/lua/compiler/module_graph';
import { resolveLuaEntryModuleIndex } from '../../toolchain/ts/lua/entry_module';
import type { LuaChunk } from '../../toolchain/ts/lua/syntax/ast';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { readWorkspaceLuaSourceText } from '../workspace/files';
import type { LuaSourceRecord, LuaSourceRegistry } from './source_registry';

export type ProgramSourceModule = {
	path: string;
	sourcePath: string;
	chunk: LuaChunk;
	source: string;
	linkValues?: ReadonlyMap<string, number>;
};

/** A module a program may include, by its text: project modules always count, library modules once required. */
export type ProgramSourceText = {
	readonly path: string;
	readonly sourcePath: string;
	readonly source: string;
	readonly role: 'project' | 'library' | 'generated';
	readonly linkValues?: ReadonlyMap<string, number>;
};

export type ProgramSources = {
	entry: ProgramSourceModule;
	modules: ProgramSourceModule[];
	/** Parsed project files and reachable library modules, reused for source publication. */
	parsed: ReadonlyMap<string, ProgramSourceModule>;
};

/** The modules of a context a program may include, by module path; `text` gives an open document's text. */
export function programSourceTexts(registry: LuaSourceRegistry, text: (record: LuaSourceRecord) => string = record => readWorkspaceLuaSourceText(registry, record)): Map<string, ProgramSourceText> {
	const available = new Map<string, ProgramSourceText>();
	for (const record of registry.records) {
		if (record.sourceKind === 'source-only') continue;
		available.set(record.module_path, { path: record.module_path, sourcePath: record.source_path, source: text(record),
			role: record.generated ? 'generated' : record.sourceKind === 'project' ? 'project' : 'library' });
	}
	return available;
}

/** Workspace membership is not executable membership. Libraries are parsed only on demand. */
export function collectProgramSources(
	available: ReadonlyMap<string, ProgramSourceText>,
	entryModulePath: string | undefined, moduleRoots: readonly string[],
): ProgramSources {
	const parsed = new Map<string, ProgramSourceModule>();
	const load = (path: string): ProgramSourceModule => {
		let module = parsed.get(path);
		if (module !== undefined) return module;
		const text = available.get(path);
		if (text === undefined) throw new Error(`Program module '${path}' is not available in this workspace.`);
		module = { path, sourcePath: text.sourcePath, source: text.source, chunk: parseLuaChunk(text.source, path).chunk, linkValues: text.linkValues };
		parsed.set(path, module);
		return module;
	};
	const project: ProgramSourceModule[] = [];
	for (const text of available.values()) {
		if (text.role === 'project') project.push(load(text.path));
	}
	const entry = entryModulePath === undefined
		? project[resolveLuaEntryModuleIndex(project)] : load(entryModulePath);
	const roots = [...moduleRoots];
	for (const text of available.values()) if (text.role === 'generated') roots.push(text.path);
	const included = new Set(collectLuaModuleDependencyClosure(
		[entry.chunk, ...roots.map(path => load(path).chunk)], new Set(available.keys()), path => load(path).chunk,
	));
	for (const path of roots) included.add(path);
	included.delete(entry.path);
	return { entry, modules: [...available.keys()].filter(path => included.has(path)).map(load), parsed };
}

/** Relinking consumes the installed image's complete source membership and entry, not today's catalog. */
export function collectInstalledProgramSources(
	sources: ReadonlyMap<string, Blua32CompiledSource>, compiledModulePaths: readonly string[],
): ProgramSources {
	const parsed = new Map<string, ProgramSourceModule>();
	for (const path of compiledModulePaths) {
		const record = sources.get(path);
		if (record === undefined) throw new Error(`Installed compiler input '${path}' has no embedded source text.`);
		const source = readBlua32CompiledSource(record);
		parsed.set(path, { path, sourcePath: record.displayPath, source, chunk: parseLuaChunk(source, path).chunk });
	}
	const entry = parsed.get(compiledModulePaths[0])!;
	const modules: ProgramSourceModule[] = [];
	for (const module of parsed.values()) if (module !== entry) modules.push(module);
	return { entry, modules, parsed };
}
