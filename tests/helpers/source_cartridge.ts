import { indexLuaLibraryFiles } from '../../scripts/rompacker/lua_inputs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import type { TraceStatementSelection } from '../../toolchain/ts/lua/compiler/trace_statement';
import { layoutRomPrefix } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { buildRomAssetSymbolModuleSourceFromSymbols, collectRomAssetSymbols } from '../../toolchain/ts/rompack/asset_symbols';
import { GX_DISPLAY_PRESET_MODULE_PATH, GX_REGISTER_MODULE_PATH, ROM_ASSET_SYMBOL_MODULE_PATH } from '../../toolchain/ts/rompack/generated_modules';
import { GX_DISPLAY_PRESET_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_display_preset_module';
import { GX_REGISTER_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_register_module';
import { buildRomBlua32Tail, finalizeRompack, generateRomAssets, getResMetaList, getResourcesList } from '../../scripts/rompacker/rombuilder';
import { prepareRomInputs } from '../../scripts/rompacker/build_inputs';
import { collectCartSourceFiles } from '../../scripts/rompacker/cart_source_files';

/** Real source scan, library closure, compiler, linker and cartridge packager. */
export async function buildSourceCartridgeFixture(
	workspace: string,
	projectRootPath: string,
	systemRom: Uint8Array,
	modules: readonly { path: string; source: string }[],
	options: { traceStatements: TraceStatementSelection; preloadModules: readonly string[]; resourceRoots?: readonly string[] },
) {
	const root = join(workspace, projectRootPath);
	for (const module of modules) {
		const path = join(root, `${module.path}.lua`);
		await mkdir(dirname(path), { recursive: true });
		await writeFile(path, module.source);
	}
	const programFiles = collectCartSourceFiles([root]);
	const libraryFiles = collectCartSourceFiles(['cartlib']);
	const inputs = await prepareRomInputs(options.resourceRoots ?? [], programFiles, { kind: 'filesystem' },
		{ modules: indexLuaLibraryFiles(libraryFiles, process.cwd()), scenarios: [], testRoots: [] });
	const metadata = await getResMetaList(inputs, {
		domain: 'cart', extraLuaFiles: programFiles, virtualRoot: root,
	});
	const assets = await generateRomAssets(await getResourcesList(metadata));
	const layout = layoutRomPrefix(assets, true, { hardware: [{ type: 'rom' }] });
	const blua32 = buildRomBlua32Tail(assets, {
		traceStatements: options.traceStatements, preloadModules: options.preloadModules,
		domain: 'cart', includeDiagnostics: true, includeSymbols: true, optLevel: 3, imageOffset: layout.nextOffset,
		ramByteCount: PSX_MACHINE_SPEC.ramBytes,
		biosImports: readBlua32BiosImports(systemRom),
		generatedLuaModules: [
			{ path: ROM_ASSET_SYMBOL_MODULE_PATH, source: buildRomAssetSymbolModuleSourceFromSymbols(collectRomAssetSymbols(layout.entries, 'cart')) },
			{ path: GX_DISPLAY_PRESET_MODULE_PATH, source: GX_DISPLAY_PRESET_MODULE_SOURCE },
			{ path: GX_REGISTER_MODULE_PATH, source: GX_REGISTER_MODULE_SOURCE },
		],
	});
	const { index } = await finalizeRompack('fixture', { projectRootPath, debug: true, layout, blua32, outputDirectory: workspace });
	return { bytes: new Uint8Array(await readFile(join(workspace, 'fixture.debug.rom'))), index };
}
