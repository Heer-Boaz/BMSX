import { compileLuaChunkToProgram, encodeCompiledProgramObject, type CompiledCartProgram, type CompiledSystemProgram } from '../../toolchain/ts/lua/compiler';
import type { OptimizationLevel } from '../../toolchain/ts/lua/compiler/optimizer';
import type { TraceStatementSelection } from '../../toolchain/ts/lua/compiler/trace_statement';
import type { ProgramCompileDomain } from '../../toolchain/ts/lua/compiler/system_boot_symbols';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { LuaCompileError, LuaSyntaxError, syntaxDiagnostic, type LuaDiagnostic } from '../../toolchain/ts/lua/errors';
import type { Blua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { linkCartBlua32Image, linkSystemBlua32Image, type LinkedCartBlua32Image, type LinkedSystemBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { BIOS_PUBLIC_MODULES, BIOS_STRING_INDEX_MODULE } from '../../toolchain/ts/rompack/system';
import { collectProgramSources, type ProgramSourceModule, type ProgramSourceText } from './program_sources';

/** How the Studio builds an image from a program: the build and the Studio's problems compile it alike. */
export type Blua32ImageOptions = {
	readonly optLevel: OptimizationLevel;
	readonly traceStatements: TraceStatementSelection;
	readonly preloadModules: readonly string[];
	readonly ramByteCount: number;
};

/** The system program is the BIOS: its public modules and string index are part of it. */
export function compileSystemBlua32Image(entry: ProgramSourceModule, modules: readonly ProgramSourceModule[], options: Blua32ImageOptions,
	dataObjects: readonly ProgramDataObject[]): { compiled: CompiledSystemProgram; linked: LinkedSystemBlua32Image } {
	const compiled = compileLuaChunkToProgram(entry.chunk, modules, {
		optLevel: options.optLevel, entrySource: entry.source, programDomain: 'system',
		publicModules: BIOS_PUBLIC_MODULES, stringIndexModule: BIOS_STRING_INDEX_MODULE,
		traceStatements: options.traceStatements, preloadModules: options.preloadModules,
	});
	return { compiled, linked: linkSystemBlua32Image(encodeCompiledProgramObject(compiled), compiled.metadata, options.ramByteCount, dataObjects, undefined) };
}

/** A cart links against the BIOS it is built for, loaded at its image's address. */
export function compileCartBlua32Image(entry: ProgramSourceModule, modules: readonly ProgramSourceModule[], options: Blua32ImageOptions,
	bios: Blua32BiosImports, loadAddress: number, dataObjects: readonly ProgramDataObject[], linkValues: ReadonlyMap<string, number> | undefined,
): { compiled: CompiledCartProgram; linked: LinkedCartBlua32Image } {
	const compiled = compileLuaChunkToProgram(entry.chunk, modules, {
		optLevel: options.optLevel, entrySource: entry.source, system: bios.system, programDomain: 'cart',
		traceStatements: options.traceStatements, preloadModules: options.preloadModules,
	});
	return { compiled, linked: linkCartBlua32Image(bios, encodeCompiledProgramObject(compiled), compiled.metadata, loadAddress, options.ramByteCount, dataObjects, linkValues) };
}

/** One context's program as its build would compile it, and the documents whose problems are asked. */
export type ProgramCheck = Blua32ImageOptions & {
	readonly domain: ProgramCompileDomain;
	/** The entry module; undefined selects the module<entry>. */
	readonly entry: string | undefined;
	/** Modules the build includes besides what the entry requires. */
	readonly roots: readonly string[];
	readonly sources: readonly ProgramSourceText[];
	/** The open documents, by module path and text. */
	readonly open: readonly { readonly path: string; readonly source: string }[];
	/** Where a cart's image is loaded. */
	readonly loadAddress: number;
};

/**
 * The problems of the open documents: what the compiler and linker refuse in the program, and the
 * syntax errors of documents outside it. Anything else the compiler throws is an internal fault.
 */
export function checkProgram(check: ProgramCheck, bios: Blua32BiosImports | null): LuaDiagnostic[] {
	const available = new Map(check.sources.map(text => [text.path, text]));
	const diagnostics: LuaDiagnostic[] = [];
	let parsed: ReadonlyMap<string, ProgramSourceModule> | undefined;
	// disable-next-line silent_catch_fallback_pattern -- a refusal is this function's result.
	try {
		const program = collectProgramSources(available, check.entry, check.roots);
		parsed = program.parsed;
		if (check.domain === 'system') compileSystemBlua32Image(program.entry, program.modules, check, []);
		else compileCartBlua32Image(program.entry, program.modules, check, bios!, check.loadAddress, [], undefined);
	} catch (error) {
		if (error instanceof LuaSyntaxError) diagnostics.push(syntaxDiagnostic(error));
		else if (error instanceof LuaCompileError && error.internalFault === undefined) diagnostics.push(...error.diagnostics);
		else throw error;
	}
	for (const { path, source } of check.open) {
		if (parsed?.has(path) || diagnostics.some(diagnostic => diagnostic.range.path === path)) continue;
		// disable-next-line silent_catch_fallback_pattern -- a document outside the program has only its syntax checked.
		try { parseLuaChunk(source, path); } catch (error) {
			if (!(error instanceof LuaSyntaxError)) throw error;
			diagnostics.push(syntaxDiagnostic(error));
		}
	}
	return diagnostics;
}
