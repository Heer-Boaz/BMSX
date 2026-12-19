import { posix, relative, resolve, sep } from 'node:path';
import { decodeBinary } from 'bmsx-common/serializer/binencoder';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import { parseBlua32SourceModule, type Blua32SourceModule, type LuaSourceFile } from '../../toolchain/ts/rompack/blua32_image_builder';
import type { PreparedUnit } from './stage';
import type { BuildReporter } from '../lib/build_reporter';
import { BIOS_PUBLIC_MODULES, BIOS_STRING_INDEX_MODULE } from '../../toolchain/ts/rompack/system';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import { layoutRomPrefix, type RomPrefixLayout } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import type { RomBuildInputs } from './build_inputs';
import { selectLuaLibraries } from './lua_inputs';
import { builtinLuaModules, linkRomImage, type RomImagePart, type RomLinkOptions } from '../../toolchain/ts/rompack/rom_build';
import type { RomLuaLibrary, RomLuaSource } from '../../toolchain/ts/rompack/rom_index';
import { reportLuaCompileErrors } from '../lib/lua_diagnostics';
import { finalizeRompack } from './rombuilder';

/** A source's path from the first root that holds it, under that root's name: a project root is
 * unnamed, a library root carries its package name. */
function sourcePath(path: string, roots: readonly RomLuaLibrary[]): string {
	const root = roots.find(root => !relative(root.path, path).startsWith('..'))!;
	return posix.join(root.name, relative(root.path, path).split(sep).join('/'));
}

function luaSource(inputs: RomBuildInputs, file: string, roots: readonly RomLuaLibrary[], programModule: boolean): RomLuaSource {
	const captured = inputs.files.get(resolve(file))!;
	return { source_path: sourcePath(captured.path, roots), normalized_source_path: relative(process.cwd(), captured.path).split(sep).join('/'),
		update_timestamp: captured.modifiedMs, program_module: programModule, src: captured.text };
}

function objectFiles(inputs: RomBuildInputs): Uint8Array[] {
	return inputs.linkFiles.filter(file => file.endsWith('.o')).map(file => inputs.files.get(file)!.bytes);
}

/** The sources a compilation's refusals can name: the generated modules, and each program source
 * from before its parse, which can refuse it. */
function compilationFiles(options: RomLinkOptions): Map<string, LuaSourceFile> {
	return new Map(options.generatedLuaModules.map(module => [module.path, { path: module.path, displayPath: module.path, source: module.source }]));
}

/** Parse a source once for this compilation, under its module path. */
function parseSource(source: RomLuaSource, files: Map<string, LuaSourceFile>): Blua32SourceModule {
	const file = { path: toLuaModulePath(source.source_path), displayPath: source.source_path, source: source.src };
	files.set(file.path, file);
	return parseBlua32SourceModule(file);
}

/** Link the program, if any, with the data objects. A cart with nothing to link has no image. */
function linkProgram(program: readonly Blua32SourceModule[], options: RomLinkOptions, debug: boolean) {
	if (options.domain === 'cart' && program.length === 0 && options.dataObjects.length === 0) return { part: null, dataSymbols: [], symbols: undefined };
	const { linked, boot, diagnosticSources } = linkRomImage(program, options);
	const part: RomImagePart = { image: linked.bytes, boot,
		diagnostics: debug && diagnosticSources !== null ? { image: linked.layout, symbols: linked.symbols, sources: diagnosticSources } : null };
	return { part, dataSymbols: linked.dataSymbols, symbols: debug && diagnosticSources !== null ? linked.symbols : undefined };
}

/** The BIOS is its Lua and its pre-baked objects (machine/bios/obj). */
export async function compileSystem(prepared: PreparedUnit, outputDirectory: string, progress: BuildReporter) {
	const { inputs, sourceFiles, recipe: { debug, optLevel, projectRoot } } = prepared;
	progress({ type: 'phase', message: 'Compile system Lua' });
	const roots = [{ name: '', path: projectRoot }];
	const options: RomLinkOptions = { domain: 'system', generatedLuaModules: builtinLuaModules('system'), dataObjects: objectFiles(inputs).map(bytes => decodeBinary(bytes) as ProgramDataObject),
		optLevel, ramByteCount: PSX_MACHINE_SPEC.ramBytes, publicModules: BIOS_PUBLIC_MODULES, stringIndexModule: BIOS_STRING_INDEX_MODULE };
	const files = compilationFiles(options);
	const { part, dataSymbols, symbols } = reportLuaCompileErrors(() =>
		linkProgram(sourceFiles.map(file => parseSource(luaSource(inputs, file, roots, true), files)), options, debug), files);
	progress({ type: 'phase', message: 'Write system ROM' });
	return finalizeRompack(prepared.target, { projectRootPath: projectRoot, libraries: [], debug, outputDirectory, part: part!, dataSymbols, symbols, sources: [], objects: [] });
}

/** A cart is its project's Lua with the Lua and objects of its link root, and the libraries they reach. */
export async function compileCart(prepared: PreparedUnit, outputDirectory: string, progress: BuildReporter) {
	const { inputs, sourceFiles, scenarioSourceFiles, linkRoot, recipe: { debug, optLevel, projectRoot } } = prepared;
	const prefix: RomPrefixLayout = layoutRomPrefix(inputs.manifest!.cart);
	const { libraries } = inputs.libraries!;
	// Innermost roots first: installed libraries and the link root lie in the project, and their
	// files are named from them.
	const roots = [...libraries, ...linkRoot === undefined ? [] : [{ name: '', path: linkRoot }], { name: '', path: projectRoot }];
	const objects = objectFiles(inputs);
	const options: RomLinkOptions = { domain: 'cart', generatedLuaModules: builtinLuaModules('cart'), dataObjects: objects.map(bytes => decodeBinary(bytes) as ProgramDataObject),
		optLevel, ramByteCount: PSX_MACHINE_SPEC.ramBytes, prefix, biosImports: readBlua32BiosImports(prepared.bios!.bytes) };
	const files = compilationFiles(options);
	const parsed = new Map<string, Blua32SourceModule>();
	const parse = (file: string) => {
		const path = resolve(file);
		let module = parsed.get(path);
		if (module === undefined) {
			module = parseSource(luaSource(inputs, path, roots, true), files);
			parsed.set(path, module);
		}
		return module;
	};
	// Libraries are reached only from the program's own files.
	const programRoots = [...sourceFiles, ...inputs.linkFiles.filter(file => file.endsWith('.lua'))];
	progress({ type: 'phase', message: programRoots.length === 0 ? 'Link cartridge data' : 'Compile cartridge Lua' });
	const { sources, part, dataSymbols, symbols } = reportLuaCompileErrors(() => {
		const selected = selectLuaLibraries(inputs, programRoots, scenarioSourceFiles, file => parse(file).chunk);
		const programFiles = [...programRoots, ...selected.program];
		const sources = programFiles.map(file => luaSource(inputs, file, roots, true));
		if (debug) for (const file of [...selected.sourceOnly, ...scenarioSourceFiles]) sources.push(luaSource(inputs, file, roots, false));
		return { sources, ...linkProgram(programFiles.map(parse), options, debug) };
	}, files);
	progress({ type: 'phase', message: 'Write cartridge ROM' });
	return finalizeRompack(prepared.target, { projectRootPath: projectRoot, libraries, debug, outputDirectory, prefix, part, dataSymbols, symbols, sources: debug ? sources : [], objects: debug ? objects : [] });
}
