import { INSTRUCTION_BYTES } from '../../../machine/ts/spec/blua32/instruction_format';
import {
	utf8FatalDecoder,
} from '../../../machine/ts/common/serializer/binencoder';
import { parseLuaChunk } from '../lua/analysis/parse';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../lua/compiler';
import type { ProgramDataObject, ProgramObjectImage } from '../lua/compiler/program_object';
import { resolveLuaEntryModuleIndex } from '../lua/entry_module';
import { selectLuaProgramModules } from '../lua/compiler/module_graph';
import type { LuaChunk } from '../lua/syntax/ast';
import { toLuaModulePath } from '../lua/module_path';
import type {
	Blua32BiosImports,
} from './blua32_bios_imports';
import type { RomAsset } from './assets';
import {
	linkCartBlua32Image,
	linkSystemBlua32Image,
	type LinkedCartBlua32Image,
	type LinkedBlua32Image,
	type LinkedSystemBlua32Image,
} from './blua32_linker';
import type {
	Blua32DiagnosticSource,
	Blua32DiagnosticSourceMap,
} from './blua32_diagnostics';
import { LuaCompileError, LuaSyntaxError, syntaxDiagnostic, type LuaDiagnostic } from '../lua/errors';
import type { TraceStatementSelection } from '../lua/compiler/trace_statement';

export type GeneratedLuaModule = {
	path: string;
	source: string;
	linkValues?: ReadonlyMap<string, number>;
};

export type Blua32SourceModule = {
	readonly path: string;
	readonly displayPath: string;
	readonly chunk: LuaChunk;
	readonly source: string;
	readonly linkValues?: ReadonlyMap<string, number>;
};

type Blua32ImageBuildOptionsBase = {
	luaModules: ReadonlyArray<Blua32SourceModule>;
	generatedLuaModules: ReadonlyArray<GeneratedLuaModule>;
	ramByteCount: number;
	optLevel: 0 | 1 | 2 | 3;
	traceStatements: TraceStatementSelection;
	preloadModules?: readonly string[];
	dataObjects: readonly ProgramDataObject[];
};

type SystemBlua32ImageBuildOptions = Blua32ImageBuildOptionsBase & {
	domain: 'system';
	/** The const modules a cart may require, by path. */
	publicModules: readonly string[];
	/** The const module whose table indexes every string value's methods. */
	stringIndexModule?: string;
};

type CartBlua32ImageBuildOptions = Blua32ImageBuildOptionsBase & {
	domain: 'cart';
	loadAddress: number;
	biosImports: Blua32BiosImports;
	/** Link values of payloads outside the image, by export name. */
	linkValues: ReadonlyMap<string, number>;
};

type Blua32ImageBuildOptions =
	| SystemBlua32ImageBuildOptions
	| CartBlua32ImageBuildOptions;

export type BuiltBlua32Image<TLinked extends LinkedBlua32Image = LinkedBlua32Image> = {
	linked: TLinked;
	object: ProgramObjectImage;
	/** Entry body boundary after section and static module initialization: the first instruction behind
	 * the header word, where a hook first sees the entry run. Tooling only. */
	entryCodeAddress: number;
	diagnosticSources: Blua32DiagnosticSourceMap;
};

/** Parse canonical program sources once for this compilation; syntax never lives in ROM. */
export function parseBlua32SourceModules(assets: ReadonlyArray<RomAsset>): Blua32SourceModule[] {
	const modules: Blua32SourceModule[] = [];
	const diagnostics: LuaDiagnostic[] = [];
	for (let index = 0; index < assets.length; index += 1) {
		const asset = assets[index];
		if (asset.type !== 'lua' || !asset.program_module) {
			continue;
		}
		const path = toLuaModulePath(asset.source_path);
		const source = utf8FatalDecoder.decode(asset.buffer!);
		let chunk: LuaChunk;
		try {
			chunk = parseLuaChunk(source, path).chunk;
		} catch (error) {
			if (!(error instanceof LuaSyntaxError)) throw error;
			diagnostics.push(syntaxDiagnostic(error));
			continue;
		}
		modules.push({
			path,
			displayPath: asset.source_path!,
			chunk,
			source,
		});
	}
	if (diagnostics.length > 0) throw new LuaCompileError(diagnostics);
	return modules;
}

export function buildBlua32Image(options: SystemBlua32ImageBuildOptions): BuiltBlua32Image<LinkedSystemBlua32Image>;
export function buildBlua32Image(options: CartBlua32ImageBuildOptions): BuiltBlua32Image<LinkedCartBlua32Image>;
export function buildBlua32Image(options: Blua32ImageBuildOptions): BuiltBlua32Image {
	const modulePaths = new Set<string>();
	const modules = options.luaModules.slice();
	for (let index = 0; index < modules.length; index += 1) {
		const module = modules[index];
		if (modulePaths.has(module.path)) {
			throw new Error(`ROM Lua module '${module.path}' is defined more than once.`);
		}
		modulePaths.add(module.path);
	}
	const entryIndex = resolveLuaEntryModuleIndex(modules);
	const entry = modules[entryIndex];
	for (let index = 0; index < options.generatedLuaModules.length; index += 1) {
		const generated = options.generatedLuaModules[index];
		if (modulePaths.has(generated.path)) {
			throw new Error(`Generated Lua module '${generated.path}' conflicts with a ROM Lua asset.`);
		}
		modulePaths.add(generated.path);
		modules.push({
			path: generated.path,
			displayPath: `${generated.path}.lua`,
			chunk: parseLuaChunk(generated.source, generated.path).chunk!,
			source: generated.source,
			linkValues: generated.linkValues,
		});
	}
	for (let index = entryIndex; index + 1 < modules.length; index += 1) {
		modules[index] = modules[index + 1];
	}
	modules.length -= 1;
	const moduleRoots = [...(options.preloadModules ?? []), ...options.generatedLuaModules.map(module => module.path)];
	if (options.domain === 'system') {
		for (const path of options.publicModules) moduleRoots.push(path);
		if (options.stringIndexModule !== undefined) moduleRoots.push(options.stringIndexModule);
	}
	const programModules = selectLuaProgramModules(entry.chunk, modules, moduleRoots);
	const diagnosticSources = new Map<string, Blua32DiagnosticSource>();
	for (let moduleIndex = 0; moduleIndex <= programModules.length; moduleIndex += 1) {
		const module = moduleIndex === 0 ? entry : programModules[moduleIndex - 1];
		diagnosticSources.set(module.chunk.locations.path, {
			displayPath: module.displayPath,
			source: module.source,
		});
	}

	if (options.domain === 'cart') {
		const compiled = compileLuaChunkToProgram(entry.chunk, programModules, {
			optLevel: options.optLevel,
			entrySource: entry.source,
			system: options.biosImports.system,
			programDomain: 'cart',
			traceStatements: options.traceStatements,
			preloadModules: options.preloadModules,
		});
		const object = encodeCompiledProgramObject(compiled);
		const linked = linkCartBlua32Image(
				options.biosImports,
				object,
				compiled.metadata,
				options.loadAddress,
				options.ramByteCount,
				options.dataObjects,
				options.linkValues,
		);
		return {
			linked,
			entryCodeAddress: linked.layout.functions[compiled.entryProtoIndex].address + INSTRUCTION_BYTES,
			object,
			diagnosticSources,
		};
	}
	const compiled = compileLuaChunkToProgram(entry.chunk, programModules, {
		optLevel: options.optLevel,
		entrySource: entry.source,
		programDomain: 'system',
		publicModules: options.publicModules,
		stringIndexModule: options.stringIndexModule,
		traceStatements: options.traceStatements,
		preloadModules: options.preloadModules,
	});
	const object = encodeCompiledProgramObject(compiled);
	const linked = linkSystemBlua32Image(
			object,
			compiled.metadata,
			options.ramByteCount,
			options.dataObjects,
			undefined,
	);
	return {
		linked,
		entryCodeAddress: linked.layout.functions[compiled.entryProtoIndex].address + INSTRUCTION_BYTES,
		object,
		diagnosticSources,
	};
}
