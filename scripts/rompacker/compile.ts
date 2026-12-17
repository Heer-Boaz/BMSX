import { resolve } from 'node:path';
import type { PreparedUnit } from './build';
import type { BuildReporter } from '../lib/build_reporter';
import {
	BIOS_PUBLIC_MODULES,
	BIOS_STRING_INDEX_MODULE,
	SYSTEM_ROM_NAME,
} from '../../toolchain/ts/rompack/system';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import type { CartRomBlua32Tail, LinkedImageObserver } from './rombuilder';
import { buildRomAssetSymbolModuleSourceFromSymbols, collectRomAssetSymbols } from '../../toolchain/ts/rompack/asset_symbols';
import {
	BLUA32_FIRMWARE_MODULE_PATH,
	GX_DISPLAY_PRESET_MODULE_PATH,
	GX_REGISTER_MODULE_PATH,
	ROM_ASSET_SYMBOL_MODULE_PATH,
} from '../../toolchain/ts/rompack/generated_modules';
import { BLUA32_FIRMWARE_MODULE_SOURCE } from '../../toolchain/ts/rompack/blua32_firmware_module';
import { GX_DISPLAY_PRESET_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_display_preset_module';
import { GX_REGISTER_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_register_module';
import { layoutRomPrefix } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { buildScenarioTestSourceAssets } from './scenario_test_sources';
import { getRomManifest } from './build_inputs';
import { LuaCompileError } from '../../toolchain/ts/lua/errors';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import type { RomAsset } from '../../toolchain/ts/rompack/assets';
import type { GeneratedLuaModule } from '../../toolchain/ts/rompack/blua32_image_builder';

/** The terminal shows each refusal at its authored file, with the line and a caret. */
function compileLua<T>(compile: () => T, assets: readonly RomAsset[], generated: readonly GeneratedLuaModule[]): T {
	try { return compile(); } catch (error) {
		if (!(error instanceof LuaCompileError)) throw error;
		throw new Error(formatLuaCompileError(error, assets, generated));
	}
}

function formatLuaCompileError(error: LuaCompileError, assets: readonly RomAsset[], generated: readonly GeneratedLuaModule[]): string {
	const sources = new Map<string, { readonly displayPath: string; readonly source: string }>();
	const decoder = new TextDecoder();
	for (const asset of assets) {
		if (asset.type === 'lua' && asset.program_module) sources.set(toLuaModulePath(asset.source_path!), { displayPath: asset.source_path!, source: decoder.decode(asset.buffer!) });
	}
	for (const module of generated) sources.set(module.path, { displayPath: module.path, source: module.source });
	const lines: string[] = [];
	for (const diagnostic of error.diagnostics) {
		const { path, start } = diagnostic.range;
		const file = sources.get(path)!;
		lines.push(`${file.displayPath}:${start.line}:${start.column}: ${diagnostic.message} [${diagnostic.code}]`);
		// disable-next-line newline_normalization_pattern -- Diagnostic line numbers refer to captured source.
		const line = file.source.split(/\r\n|\r|\n/)[start.line - 1];
		lines.push(line, `${line.slice(0, start.column - 1).replace(/[^\t]/g, ' ')}^`);
	}
	if (error.internalFault !== undefined) lines.push('', 'Internal compiler error after these refusals:', error.internalFault.stack!);
	return lines.join('\n');
}

export async function compileSystem(prepared: PreparedUnit, outputDirectory: string, progress: BuildReporter, observeLinked?: LinkedImageObserver) {
	const { inputs, sourceFiles, recipe: { debug, optLevel, projectRoot: virtualRoot } } = prepared;
	const { buildRomBlua32Tail, createTextureAtlases, finalizeRompack, generateRomAssets,
		getResMetaList, getResourcesList } = await import('./rombuilder');

	progress({ type: 'phase', message: 'Scan system resources' });
	const BIOSResMetaList = await getResMetaList(inputs, {
		domain: 'system',
		extraLuaFiles: sourceFiles,
		virtualRoot,
	}, progress);
	progress({ type: 'phase', message: 'Load system resources' });
	const BIOSResources = await getResourcesList(BIOSResMetaList);
	progress({ type: 'phase', message: 'Build system textures' });
	await createTextureAtlases(BIOSResources, progress);
	progress({ type: 'phase', message: 'Build system assets' });
	const BIOSRomAssets = await generateRomAssets(BIOSResources, progress);
	progress({ type: 'phase', message: 'Compile system Lua' });
	const generatedLuaModules = [
		{ path: BLUA32_FIRMWARE_MODULE_PATH, source: BLUA32_FIRMWARE_MODULE_SOURCE },
		{ path: GX_DISPLAY_PRESET_MODULE_PATH, source: GX_DISPLAY_PRESET_MODULE_SOURCE },
		{ path: GX_REGISTER_MODULE_PATH, source: GX_REGISTER_MODULE_SOURCE },
	];
	const BIOSBlua32 = compileLua(() => buildRomBlua32Tail(BIOSRomAssets, {
		observeLinked,
		generatedLuaModules,
		includeDiagnostics: debug,
		includeSymbols: debug,
		includeSources: debug,
		optLevel,
		publicModules: BIOS_PUBLIC_MODULES,
		stringIndexModule: BIOS_STRING_INDEX_MODULE,
		ramByteCount: PSX_MACHINE_SPEC.ramBytes,
		domain: 'system',
	}), BIOSRomAssets, generatedLuaModules);
	progress({ type: 'phase', message: 'Write system ROM' });
	return finalizeRompack(SYSTEM_ROM_NAME, { projectRootPath: virtualRoot, status: progress, debug, blua32: BIOSBlua32, outputDirectory });
}

export async function compileCart(prepared: PreparedUnit, outputDirectory: string, name: string, systemRom: Uint8Array, progress: BuildReporter, observeLinked?: LinkedImageObserver) {
	const { inputs, sourceFiles: cartSourceFiles, scenarioSourceFiles,
		recipe: { debug, optLevel, projectRoot: virtualRoot } } = prepared;
	const romManifest = getRomManifest(inputs);
	if (romManifest === null) throw new Error(`ROM manifest missing in ${virtualRoot}`);
	const biosImports = cartSourceFiles.length === 0 ? undefined : readBlua32BiosImports(systemRom);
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
	const romLayout = layoutRomPrefix(romAssets, debug, romManifest);
	let blua32: CartRomBlua32Tail | null = null;
	if (biosImports !== undefined) {
		const assetSymbols = collectRomAssetSymbols(romLayout.entries, 'cart');
		const assetSymbolModuleSource = buildRomAssetSymbolModuleSourceFromSymbols(assetSymbols);
		progress({ type: 'phase', message: 'Compile cartridge Lua' });
		const generatedLuaModules = [
			{ path: ROM_ASSET_SYMBOL_MODULE_PATH, source: assetSymbolModuleSource },
			{ path: GX_DISPLAY_PRESET_MODULE_PATH, source: GX_DISPLAY_PRESET_MODULE_SOURCE },
			{ path: GX_REGISTER_MODULE_PATH, source: GX_REGISTER_MODULE_SOURCE },
		];
		blua32 = compileLua(() => buildRomBlua32Tail(romAssets, {
			observeLinked,
			includeDiagnostics: debug,
			includeSymbols: debug,
			optLevel,
			imageOffset: romLayout.nextOffset,
			ramByteCount: PSX_MACHINE_SPEC.ramBytes,
			domain: 'cart',
			biosImports,
			generatedLuaModules,
		}), romAssets, generatedLuaModules);
	}
	progress({ type: 'phase', message: 'Write cartridge ROM' });
	return finalizeRompack(name, { projectRootPath: virtualRoot, status: progress, debug, blua32, layout: romLayout, outputDirectory });
}
