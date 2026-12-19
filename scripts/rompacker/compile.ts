import { posix, relative, resolve, sep } from 'node:path';
import { decodeBinary } from '../../machine/ts/common/serializer/binencoder';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import { parseBlua32SourceModules, type LuaSourceFile } from '../../toolchain/ts/rompack/blua32_image_builder';
import type { PreparedUnit } from './stage';
import type { BuildReporter } from '../lib/build_reporter';
import { BIOS_PUBLIC_MODULES, BIOS_STRING_INDEX_MODULE, SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { layoutRomPrefix, type RomPrefixLayout } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { getRomManifest, type RomBuildInputs } from './build_inputs';
import { builtinLuaModules, linkRomImage, type RomImagePart, type RomLinkOptions } from '../../toolchain/ts/rompack/rom_build';
import type { RomLuaLibrary, RomLuaSource } from '../../toolchain/ts/rompack/rom_index';
import { reportLuaCompileErrors } from '../lib/lua_diagnostics';
import { finalizeRompack, type LinkedImageObserver } from './rombuilder';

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

/** Compile the program, if any, and link it with the data objects. A cart with nothing to link has no image. */
function linkProgram(sources: readonly RomLuaSource[], options: RomLinkOptions, debug: boolean, observeLinked?: LinkedImageObserver) {
	const program: LuaSourceFile[] = sources.filter(source => source.program_module)
		.map(source => ({ path: toLuaModulePath(source.source_path), displayPath: source.source_path, source: source.src }));
	if (options.domain === 'cart' && program.length === 0 && options.dataObjects.length === 0) return { part: null, dataSymbols: [], symbols: undefined };
	const shown = [...program, ...options.generatedLuaModules.map(module => ({ path: module.path, displayPath: module.path, source: module.source }))];
	const { linked, boot, diagnosticSources } = reportLuaCompileErrors(() => linkRomImage(parseBlua32SourceModules(program), options), shown);
	observeLinked?.(linked);
	const part: RomImagePart = { image: linked.bytes, boot,
		diagnostics: debug && diagnosticSources !== null ? { image: linked.layout, symbols: linked.symbols, sources: diagnosticSources } : null };
	return { part, dataSymbols: linked.dataSymbols, symbols: debug && diagnosticSources !== null ? linked.symbols : undefined };
}

/** The BIOS is its Lua and its pre-baked objects (machine/bios/obj). */
export async function compileSystem(prepared: PreparedUnit, outputDirectory: string, progress: BuildReporter, observeLinked?: LinkedImageObserver) {
	const { inputs, sourceFiles, recipe: { debug, optLevel, projectRoot } } = prepared;
	progress({ type: 'phase', message: 'Compile system Lua' });
	const roots = [{ name: '', path: projectRoot }];
	const sources = sourceFiles.map(file => luaSource(inputs, file, roots, true));
	const { part, dataSymbols, symbols } = linkProgram(sources, { domain: 'system', generatedLuaModules: builtinLuaModules('system'), dataObjects: objectFiles(inputs).map(bytes => decodeBinary(bytes) as ProgramDataObject),
		optLevel, ramByteCount: PSX_MACHINE_SPEC.ramBytes, publicModules: BIOS_PUBLIC_MODULES, stringIndexModule: BIOS_STRING_INDEX_MODULE }, debug, observeLinked);
	progress({ type: 'phase', message: 'Write system ROM' });
	return finalizeRompack(SYSTEM_ROM_NAME, { projectRootPath: projectRoot, libraries: [], debug, outputDirectory, part: part!, dataSymbols, symbols, sources: [], objects: [] });
}

/** A cart is its project's Lua with the Lua and objects of its link root, and the libraries they reach. */
export async function compileCart(prepared: PreparedUnit, outputDirectory: string, name: string, systemRom: Uint8Array, progress: BuildReporter, observeLinked?: LinkedImageObserver) {
	const { inputs, sourceFiles, scenarioSourceFiles, linkRoot, recipe: { debug, optLevel, projectRoot } } = prepared;
	const prefix: RomPrefixLayout = layoutRomPrefix(getRomManifest(inputs));
	// A cart's inputs always select its libraries.
	const libraries = inputs.libraries!;
	// Innermost roots first: installed libraries and the link root lie in the project, and their
	// files are named from them.
	const roots = [...libraries.libraries, ...linkRoot === undefined ? [] : [{ name: '', path: linkRoot }], { name: '', path: projectRoot }];
	const programFiles = [...sourceFiles, ...inputs.linkFiles.filter(file => file.endsWith('.lua')), ...libraries.program];
	const sources = programFiles.map(file => luaSource(inputs, file, roots, true));
	if (debug) for (const file of [...libraries.sourceOnly, ...scenarioSourceFiles]) sources.push(luaSource(inputs, file, roots, false));
	const objects = objectFiles(inputs);
	progress({ type: 'phase', message: programFiles.length === 0 ? 'Link cartridge data' : 'Compile cartridge Lua' });
	const { part, dataSymbols, symbols } = linkProgram(sources, { domain: 'cart', generatedLuaModules: builtinLuaModules('cart'), dataObjects: objects.map(bytes => decodeBinary(bytes) as ProgramDataObject),
		optLevel, ramByteCount: PSX_MACHINE_SPEC.ramBytes, prefix, biosImports: readBlua32BiosImports(systemRom) }, debug, observeLinked);
	progress({ type: 'phase', message: 'Write cartridge ROM' });
	return finalizeRompack(name, { projectRootPath: projectRoot, libraries: libraries.libraries, debug, outputDirectory, prefix, part, dataSymbols, symbols, sources: debug ? sources : [], objects: debug ? objects : [] });
}
