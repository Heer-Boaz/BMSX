import { indexLuaLibraryFiles } from '../../scripts/rompacker/lua_inputs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import type { TraceStatementSelection } from '../../toolchain/ts/lua/compiler/trace_statement';
import { layoutRomPrefix } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { GX_DISPLAY_PRESET_MODULE_PATH, GX_REGISTER_MODULE_PATH } from '../../toolchain/ts/rompack/generated_modules';
import { GX_DISPLAY_PRESET_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_display_preset_module';
import { GX_REGISTER_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_register_module';
import { linkAssetRom, writeAssetRom } from './asset_rom';
import type { RomAsset } from '../../cartlib/tools/assets';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import { prepareRomInputs } from '../../scripts/rompacker/build_inputs';
import { collectCartSourceFiles } from '../../scripts/rompacker/cart_source_files';

/** Real source scan, library closure, compiler, linker and cartridge packager. */
export async function buildSourceCartridgeFixture(
	workspace: string,
	projectRootPath: string,
	systemRom: Uint8Array,
	modules: readonly { path: string; source: string }[],
	options: { traceStatements: TraceStatementSelection; preloadModules: readonly string[] },
) {
	const root = join(workspace, projectRootPath);
	for (const module of modules) {
		const path = join(root, `${module.path}.lua`);
		await mkdir(dirname(path), { recursive: true });
		await writeFile(path, module.source);
	}
	const programFiles = collectCartSourceFiles([root]);
	const libraryFiles = collectCartSourceFiles(['cartlib']);
	const inputs = await prepareRomInputs([], programFiles, { kind: 'filesystem' },
		{ modules: indexLuaLibraryFiles(libraryFiles, process.cwd()), scenarios: [], testRoots: [] });
	const assets: RomAsset[] = [...programFiles, ...inputs.libraries!.program].map(path => {
		const file = inputs.files.get(resolve(path))!, workspacePath = relative(process.cwd(), file.path);
		const sourcePath = workspacePath.startsWith(projectRootPath + sep) ? relative(root, file.path) : workspacePath;
		return { resid: toLuaModulePath(sourcePath), type: 'lua', buffer: file.bytes, program_module: true,
			source_path: sourcePath, normalized_source_path: workspacePath, update_timestamp: file.modifiedMs };
	});
	const prefix = layoutRomPrefix({ hardware: [{ type: 'rom' }] });
	const built = linkAssetRom(assets, {
		traceStatements: options.traceStatements, preloadModules: options.preloadModules,
		domain: 'cart', debug: true, optLevel: 3, prefix,
		ramByteCount: PSX_MACHINE_SPEC.ramBytes,
		biosImports: readBlua32BiosImports(systemRom),
		generatedLuaModules: [
			{ path: GX_DISPLAY_PRESET_MODULE_PATH, source: GX_DISPLAY_PRESET_MODULE_SOURCE },
			{ path: GX_REGISTER_MODULE_PATH, source: GX_REGISTER_MODULE_SOURCE },
		],
	});
	const { index } = await writeAssetRom('fixture', built, { projectRootPath, debug: true, prefix, outputDirectory: workspace });
	return { bytes: new Uint8Array(await readFile(join(workspace, 'fixture.debug.rom'))), index };
}
