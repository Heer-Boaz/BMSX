import type { BuildReporter } from '../lib/build_reporter';
import { createHash } from 'node:crypto';
import { link, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { RomArtifactStore, romBuildKey, type PreparedRomArtifact } from './artifacts';
import { romToolchainIdentity } from './build_state';
import type { RomArtifact, RomBuildUnit, RomBuildRecipe } from '../../toolchain/ts/rompack/build_manifest';
import { biosSourcePath, prepareRomInputs, type RomBuildInputs } from './build_inputs';
import libraryRoots from '../../lua-libraries.json' with { type: 'json' };
import { indexLuaLibraryFiles } from './lua_inputs';
import { collectCartSourceFiles } from './cart_source_files';
import { collectScenarioTestSourceFiles } from './scenario_test_sources';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { LuaError } from '../../toolchain/ts/lua/errors';
import { SCENARIO_TEST_SOURCE_SUFFIX } from '../../toolchain/ts/rompack/scenario_test';
import type { LinkedImageObserver, finalizeRompack } from './rombuilder';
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
	const systemDirectory = join(stage, 'system');
	const toolchain = romToolchainIdentity(options.inputAccess);
	const target = options.domain === 'cart' ? options.target : 'system';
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
	const systemKey = romBuildKey({ name: SYSTEM_ROM_NAME, recipe: system.recipe, inputs: system.inputs.identity });
	const cachedSystem = options.force || observeLinked ? undefined : await store.find(systemKey);
	if (cart === undefined && cachedSystem !== undefined && cachedSystem.cart === undefined) {
		progress({ type: 'phase', message: 'Unchanged inputs and recipe' }); return { artifact: cachedSystem, reused: true };
	}
	let systemUnit: RomBuildUnit;
	if (cachedSystem !== undefined) systemUnit = cachedSystem.system;
	else {
		const { compileSystem } = await import('./compile');
		const outputs = await stageUnit(system, systemDirectory, () => compileSystem(system, systemDirectory, progress, observeLinked));
		systemUnit = { key: systemKey, name: SYSTEM_ROM_NAME, recipe: system.recipe, inputs: system.inputs.identity,
			outputs: outputs.map(output => ({ file: `system/${output.file}`, digest: output.digest })) };
	}
	// Link identity includes the selected system's actual output bytes, not just its intended recipe.
	const cartKey = cart === undefined ? undefined : romBuildKey({ name: target, recipe: cart.recipe,
		inputs: cart.inputs.identity, system: systemKey, systemRom: systemUnit.outputs.find(output => output.file.endsWith('.rom'))!.digest });
	if (cart !== undefined && !options.force && !observeLinked) {
		const cached = await store.find(cartKey!);
		if (cached !== undefined) { progress({ type: 'phase', message: 'Unchanged inputs and recipe' }); return { artifact: cached, reused: true }; }
	}
	if (cachedSystem !== undefined) {
		await mkdir(systemDirectory, { recursive: true });
		for (const output of systemUnit.outputs) await link(join(store.directory(cachedSystem.id), output.file), join(stage, output.file));
	}
	let cartUnit: RomBuildUnit | undefined;
	if (cart !== undefined) {
		const { compileCart } = await import('./compile');
		const systemRom = await readFile(join(systemDirectory, `${SYSTEM_ROM_NAME}${options.debug ? '.debug' : ''}.rom`));
		cartUnit = { key: cartKey!, name: target, recipe: cart.recipe, inputs: cart.inputs.identity,
			outputs: await stageUnit(cart, stage, () => compileCart(cart, stage, target, systemRom, progress, observeLinked)) };
	}
	const contents = { target, system: systemUnit, cart: cartUnit };
	const artifact: RomArtifact = { id: romBuildKey(contents), ...contents };
	return { artifact, reused: false };
}

// The index belongs to the immutable build, not the ROM export.
async function stageUnit(unit: PreparedUnit, directory: string, work: () => ReturnType<typeof finalizeRompack>) {
	try {
		const { rom, index } = await work();
		await writeFile(join(directory, 'index.bin'), index);
		return [rom, { file: 'index.bin', digest: createHash('sha256').update(index).digest('hex') }];
	} catch (error) {
		if (!(error instanceof LuaError)) throw error;
		const file = unit.inputs.files.get(resolve(error.path)) ?? unit.inputs.files.get(resolve(unit.recipe.projectRoot, error.path));
		if (file === undefined) throw error; // Generated module diagnostics have no filesystem source.
		// disable-next-line newline_normalization_pattern -- Diagnostic line numbers refer to captured source.
		const source = file.text.split(/\r\n|\r|\n/)[error.line - 1];
		throw new Error(`${file.path}:${error.line}:${error.column}: ${error.message}\n${source}\n${' '.repeat(Math.max(0, error.column - 1))}^`);
	}
}
