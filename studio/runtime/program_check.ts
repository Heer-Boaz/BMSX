import { compileLuaChunkToProgram, encodeCompiledProgramObject, type CompiledCartProgram } from 'bmsx-sdk/toolchain/ts/lua/compiler';
import type { OptimizationLevel } from 'bmsx-sdk/toolchain/ts/lua/compiler/optimizer';
import type { TraceStatementSelection } from 'bmsx-sdk/toolchain/ts/lua/compiler/trace_statement';
import { parseLuaChunk } from 'bmsx-sdk/toolchain/ts/lua/analysis/parse';
import { LuaCompileError, LuaSyntaxError, syntaxDiagnostic, type LuaDiagnostic } from 'bmsx-sdk/toolchain/ts/lua/errors';
import type { Blua32BiosImports } from 'bmsx-sdk/toolchain/ts/rompack/blua32_bios_imports';
import type { ProgramDataObject } from 'bmsx-sdk/toolchain/ts/lua/compiler/program_object';
import { linkCartBlua32Image, type LinkedCartBlua32Image } from 'bmsx-sdk/toolchain/ts/rompack/blua32_linker';
import { collectProgramSources, type ProgramSourceModule, type ProgramSourceText } from './program_sources';

/** How the Studio builds an image from a program: the build and the Studio's problems compile it alike. */
export type Blua32ImageOptions = {
	readonly optLevel: OptimizationLevel;
	readonly traceStatements: TraceStatementSelection;
	readonly preloadModules: readonly string[];
	readonly ramByteCount: number;
};

/** A cart links against the BIOS it is built for, loaded at its image's address. */
export function compileCartBlua32Image(entry: ProgramSourceModule, modules: readonly ProgramSourceModule[], options: Blua32ImageOptions,
	bios: Blua32BiosImports, loadAddress: number, dataObjects: readonly ProgramDataObject[],
): { compiled: CompiledCartProgram; linked: LinkedCartBlua32Image } {
	const compiled = compileLuaChunkToProgram(entry.chunk, modules, {
		optLevel: options.optLevel, entrySource: entry.source, system: bios.system, programDomain: 'cart',
		traceStatements: options.traceStatements, preloadModules: options.preloadModules,
	});
	return { compiled, linked: linkCartBlua32Image(bios, encodeCompiledProgramObject(compiled), compiled.metadata, loadAddress, options.ramByteCount, dataObjects) };
}

/** One context's program as its build would compile it, and the documents whose problems are asked. */
export type ProgramCheck = Blua32ImageOptions & {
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
export function checkProgram(check: ProgramCheck, bios: Blua32BiosImports): LuaDiagnostic[] {
	const available = new Map(check.sources.map(text => [text.path, text]));
	const diagnostics: LuaDiagnostic[] = [];
	let parsed: ReadonlyMap<string, ProgramSourceModule> | undefined;
	// disable-next-line silent_catch_fallback_pattern -- a refusal is this function's result.
	try {
		const program = collectProgramSources(available, check.entry, check.roots);
		parsed = program.parsed;
		compileCartBlua32Image(program.entry, program.modules, check, bios, check.loadAddress, []);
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
