import type { BuildReporter } from '../lib/build_reporter';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { RomArtifactStore, romBuildKey, type PreparedRomArtifact } from './artifacts';
import { romToolchainIdentity } from './build_state';
import type { RomBuildRecipe } from '../../toolchain/ts/rompack/build_manifest';
import { biosSourcePath, prepareRomInputs, type RomBuildInputs } from './build_inputs';
import libraryRoots from '../../lua-libraries.json' with { type: 'json' };
import { indexLuaLibraryFiles } from './lua_inputs';
import { collectCartSourceFiles } from './cart_source_files';
import { collectScenarioTestSourceFiles } from './scenario_test_sources';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { LuaError } from '../../toolchain/ts/lua/errors';
import { SCENARIO_TEST_SOURCE_SUFFIX } from '../../toolchain/ts/rompack/scenario_test';
import type { LinkedImageObserver } from './rombuilder';
import type { FileAccess } from '../lib/file_access';

export type MediaBuildOptions = { debug: boolean; optLevel: 0 | 1 | 2 | 3; force: boolean; respath?: string; systemRoot?: string;
	inputAccess: FileAccess }
	& ({ domain: 'system' } | { domain: 'cart'; target: string });
export type PreparedUnit = {
	inputs: RomBuildInputs; recipe: RomBuildRecipe; sourceFiles: string[];
	scenarioSourceFiles: string[];
};

/** Capture both domains before compiling either. The cart links to this build's system ROM. */
export async function prepareMediaBuild(options: MediaBuildOptions, store: RomArtifactStore, stage: string, progress: BuildReporter, observeLinked?: LinkedImageObserver): Promise<PreparedRomArtifact> {
	progress({ type: 'phase', message: 'Capture inputs' });
	const systemStage = options.domain === 'cart' ? join(stage, 'dependency') : stage;
	const toolchain = romToolchainIdentity(options.inputAccess);
	const target = options.domain === 'cart' ? options.target : SYSTEM_ROM_NAME;
	const systemRoot = options.systemRoot ?? biosSourcePath;
	const systemResources = options.domain === 'system' && options.respath !== undefined ? options.respath : join(systemRoot, 'res');
	const systemSources = collectCartSourceFiles([systemRoot]);
	const system: PreparedUnit = { inputs: await prepareRomInputs([systemResources], systemSources, options.inputAccess),
		recipe: { domain: 'system', debug: options.debug, optLevel: options.optLevel, projectRoot: join(systemResources, '..'), toolchain },
		sourceFiles: systemSources, scenarioSourceFiles: [] };
	let cart: PreparedUnit | undefined;
	if (options.domain === 'cart') {
		const respath = options.respath ?? join('carts', target, 'res'), projectRoot = join(respath, '..');
		const sourceFiles = collectCartSourceFiles([projectRoot]).filter(path => !path.endsWith(SCENARIO_TEST_SOURCE_SUFFIX));
		const debugSources = options.debug && sourceFiles.length !== 0;
		const scenarioSourceFiles = debugSources ? collectScenarioTestSourceFiles(projectRoot) : [];
		const testRoots = debugSources ? collectCartSourceFiles(['tests/guest']) : [];
		const roots = debugSources ? [...libraryRoots, join('tests', projectRoot)] : libraryRoots;
		const modules = indexLuaLibraryFiles([...collectCartSourceFiles(roots), ...testRoots], process.cwd());
		cart = { inputs: await prepareRomInputs([respath], sourceFiles, options.inputAccess,
			{ modules, scenarios: scenarioSourceFiles, testRoots }),
			recipe: { domain: 'cart', debug: options.debug, optLevel: options.optLevel, projectRoot, toolchain },
			sourceFiles, scenarioSourceFiles };
	}
	const systemKey = romBuildKey({ target: SYSTEM_ROM_NAME, recipe: system.recipe, inputs: system.inputs.identity });
	const cachedSystem = options.force || observeLinked ? undefined : await store.find(SYSTEM_ROM_NAME, system.recipe, systemKey);
	const bios = cachedSystem ?? await stageUnit(system, systemStage, SYSTEM_ROM_NAME, systemKey);
	if (cart === undefined) return { artifact: bios, reused: cachedSystem !== undefined };

	const cartKey = romBuildKey({ target, recipe: cart.recipe, inputs: cart.inputs.identity, systemId: bios.id });
	if (!options.force && !observeLinked) {
		const cached = await store.find(target, cart.recipe, cartKey);
		if (cached !== undefined) {
			progress({ type: 'phase', message: 'Unchanged inputs and recipe' });
			return { artifact: cached, reused: true };
		}
	}
	const root = cachedSystem === undefined ? systemStage : store.directory(bios.id);
	const systemRom = await readFile(join(root, bios.outputs.find(output => output.file.endsWith('.rom'))!.file));
	const artifact = await stageUnit(cart, stage, target, cartKey, { id: bios.id, bytes: systemRom });
	return { artifact, reused: false, dependency: cachedSystem === undefined ? bios : undefined };

	async function stageUnit(unit: PreparedUnit, root: string, target: string, key: string, bios?: { id: string; bytes: Uint8Array }) {
		const { compileSystem, compileCart } = await import('./compile');
		const prefix = bios === undefined ? 'system/' : '';
		const directory = join(root, prefix);
		try {
			const { rom, index } = bios === undefined
				? await compileSystem(unit, directory, progress, observeLinked)
				: await compileCart(unit, directory, target, bios.bytes, progress, observeLinked);
			await writeFile(join(directory, 'index.bin'), index);
			const outputs = [
				{ file: prefix + rom.file, digest: rom.digest },
				{ file: prefix + 'index.bin', digest: createHash('sha256').update(index).digest('hex') },
			];
			const result = { key, target, recipe: unit.recipe, inputs: unit.inputs.identity, outputs, systemId: bios?.id };
			return { id: romBuildKey(result), ...result };
		} catch (error) {
			if (!(error instanceof LuaError)) throw error;
			const file = unit.inputs.files.get(resolve(error.path)) ?? unit.inputs.files.get(resolve(unit.recipe.projectRoot, error.path));
			if (file === undefined) throw error; // Generated module diagnostics have no filesystem source.
			// disable-next-line newline_normalization_pattern -- Diagnostic line numbers refer to captured source.
			const source = file.text.split(/\r\n|\r|\n/)[error.line - 1];
			throw new Error(`${file.path}:${error.line}:${error.column}: ${error.message}\n${source}\n${' '.repeat(Math.max(0, error.column - 1))}^`);
		}
	}
}
