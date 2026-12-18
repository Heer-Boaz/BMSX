import { relative, resolve, sep } from 'node:path';
import { decodeBinary } from '../../machine/ts/common/serializer/binencoder';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import { encodeBlua32SymbolsImage } from '../../toolchain/ts/rompack/blua32_symbols';
import { parseBlua32SourceModules } from '../../toolchain/ts/rompack/blua32_image_builder';
import type { PreparedUnit } from './build';
import type { BuildReporter } from '../lib/build_reporter';
import {
	BIOS_PUBLIC_MODULES,
	BIOS_STRING_INDEX_MODULE,
	SYSTEM_ROM_NAME,
} from '../../toolchain/ts/rompack/system';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import type { CartRomBlua32Tail, LinkedImageObserver } from './rombuilder';
import { layoutRomPrefix } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { buildScenarioTestSourceAssets } from './scenario_test_sources';
import { getRomManifest } from './build_inputs';
import { romLuaSources, type RomAsset } from '../../toolchain/ts/rompack/assets';
import { builtinLuaModules, linkRomImage } from '../../toolchain/ts/rompack/rom_build';
import { reportLuaCompileErrors } from '../lib/lua_diagnostics';
import type { GeneratedLuaModule, LuaSourceFile } from '../../toolchain/ts/rompack/blua32_image_builder';

/** Diagnostics show the program's own files and the generated modules by their module path. */
function luaSources(assets: readonly RomAsset[], generated: readonly GeneratedLuaModule[]): LuaSourceFile[] {
	return [...romLuaSources(assets), ...generated.map(module => ({ path: module.path, displayPath: module.path, source: module.source }))];
}

/** The BIOS is its Lua and its pre-baked objects (machine/bios/obj): no resource is converted. */
export async function compileSystem(prepared: PreparedUnit, outputDirectory: string, progress: BuildReporter, observeLinked?: LinkedImageObserver) {
	const { inputs, sourceFiles, recipe: { debug, optLevel, projectRoot } } = prepared;
	const { finalizeRompack } = await import('./rombuilder');
	progress({ type: 'phase', message: 'Compile system Lua' });
	const root = resolve(projectRoot);
	const sources: LuaSourceFile[] = sourceFiles.map(file => {
		const displayPath = relative(root, resolve(file)).split(sep).join('/');
		return { path: toLuaModulePath(displayPath), displayPath, source: inputs.files.get(resolve(file))!.text };
	});
	const dataObjects = inputs.resourceFiles.filter(file => file.endsWith('.o'))
		.map(file => decodeBinary(inputs.files.get(resolve(file))!.bytes) as ProgramDataObject);
	const generatedLuaModules = builtinLuaModules('system');
	const { linked, boot, diagnosticSources } = reportLuaCompileErrors(() => linkRomImage(parseBlua32SourceModules(sources), {
		domain: 'system', generatedLuaModules, dataObjects, optLevel, ramByteCount: PSX_MACHINE_SPEC.ramBytes,
		publicModules: BIOS_PUBLIC_MODULES, stringIndexModule: BIOS_STRING_INDEX_MODULE,
	}), [...sources, ...generatedLuaModules.map(module => ({ path: module.path, displayPath: module.path, source: module.source }))]);
	observeLinked?.(linked);
	progress({ type: 'phase', message: 'Write system ROM' });
	return finalizeRompack(SYSTEM_ROM_NAME, { projectRootPath: projectRoot, status: progress, debug, outputDirectory, blua32: {
		domain: 'system', entries: [], image: linked.bytes, boot,
		symbols: debug ? encodeBlua32SymbolsImage(linked.symbols) : undefined,
		diagnostics: debug ? { image: linked.layout, symbols: linked.symbols, sources: diagnosticSources! } : null,
	} });
}

export async function compileCart(prepared: PreparedUnit, outputDirectory: string, name: string, systemRom: Uint8Array, progress: BuildReporter, observeLinked?: LinkedImageObserver) {
	const { inputs, sourceFiles: cartSourceFiles, scenarioSourceFiles,
		recipe: { debug, optLevel, projectRoot: virtualRoot } } = prepared;
	const romManifest = getRomManifest(inputs);
	if (romManifest === null) throw new Error(`ROM manifest missing in ${virtualRoot}`);
	const biosImports = readBlua32BiosImports(systemRom);
	const { buildRomBlua32Tail, createTextureAtlases, finalizeRompack, generateRomAssets,
		getResMetaList, getResourcesList } = await import('./rombuilder');
	progress({ type: 'phase', message: 'Scan resources' });
	const romResMetaList = await getResMetaList(inputs, {
		domain: 'cart',
		extraLuaFiles: cartSourceFiles,
		virtualRoot,
	}, progress);
	// Build resources
	progress({ type: 'phase', message: 'Load resources' });
	const resources = await getResourcesList(romResMetaList);

	progress({ type: 'phase', message: 'Generate GX textures' });
	await createTextureAtlases(resources, progress);

	progress({ type: 'phase', message: 'Generate ROM assets' });
	const romAssets = await generateRomAssets(resources, progress);
	romAssets.push(...buildScenarioTestSourceAssets(scenarioSourceFiles.map(file => inputs.files.get(resolve(file))!), virtualRoot));
	const prefix = layoutRomPrefix(romManifest);
	let blua32: CartRomBlua32Tail | null = null;
	// A cart with nothing to link, no program and no assets, has no image.
	if (romAssets.length !== 0) {
		progress({ type: 'phase', message: cartSourceFiles.length === 0 ? 'Link cartridge data' : 'Compile cartridge Lua' });
		const generatedLuaModules = builtinLuaModules('cart');
		blua32 = reportLuaCompileErrors(() => buildRomBlua32Tail(romAssets, {
			observeLinked,
			includeDiagnostics: debug,
			includeSymbols: debug,
			includeSources: debug,
			optLevel,
			prefix,
			ramByteCount: PSX_MACHINE_SPEC.ramBytes,
			domain: 'cart',
			biosImports,
			generatedLuaModules,
		}), luaSources(romAssets, generatedLuaModules));
	}
	progress({ type: 'phase', message: 'Write cartridge ROM' });
	return finalizeRompack(name, { projectRootPath: virtualRoot, status: progress, debug, blua32, prefix, outputDirectory });
}
