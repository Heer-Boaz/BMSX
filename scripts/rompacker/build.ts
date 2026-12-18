import type { BuildReporter } from '../lib/build_reporter';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { RomArtifactStore, romBuildKey, type PreparedRomArtifact } from './artifacts';
import { sourceTreeIdentity, TOOLCHAIN_ROOTS } from './build_state';
import type { RomBuildRecipe } from '../../toolchain/ts/rompack/build_manifest';
import { biosSourcePath, prepareRomInputs, type RomBuildInputs } from './build_inputs';
import libraryRoots from '../../lua-libraries.json' with { type: 'json' };
import { indexLuaLibraryFiles } from './lua_inputs';
import { collectCartSourceFiles } from './cart_source_files';
import { collectScenarioTestSourceFiles } from './scenario_test_sources';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { SCENARIO_TEST_SOURCE_SUFFIX } from '../../toolchain/ts/rompack/scenario_test';
import type { LinkedImageObserver } from './rombuilder';
import type { FileAccess } from '../lib/file_access';

/** A cart is its project's Lua, the Lua and objects under its link root (made by tools that run
 * before the link) and its ROM manifest, linked against the BIOS build exported at `systemRom`.
 * `attachments` are published with the build, unread, for the tools that made them. */
export type CartBuildSelection = { domain: 'cart'; target: string; projectRoot: string; manifest: string; linkRoot?: string;
	attachments?: readonly string[]; systemRom: string };
export type MediaBuildOptions = { debug: boolean; optLevel: 0 | 1 | 2 | 3; force: boolean; inputAccess: FileAccess }
	& ({ domain: 'system' } | CartBuildSelection);
export type PreparedUnit = {
	inputs: RomBuildInputs; recipe: RomBuildRecipe; sourceFiles: string[];
	scenarioSourceFiles: string[]; linkRoot?: string;
};

/** A BIOS build compiles the BIOS; a cart build links against the BIOS build exported at `systemRom`. */
export async function prepareMediaBuild(options: MediaBuildOptions, store: RomArtifactStore, stage: string, progress: BuildReporter, observeLinked?: LinkedImageObserver): Promise<PreparedRomArtifact> {
	progress({ type: 'phase', message: 'Capture inputs' });
	const toolchain = sourceTreeIdentity(TOOLCHAIN_ROOTS, options.inputAccess);
	if (options.domain === 'system') {
		const sourceFiles = collectCartSourceFiles([biosSourcePath]);
		const system: PreparedUnit = { inputs: await prepareRomInputs([join(biosSourcePath, 'obj')], sourceFiles, options.inputAccess),
			recipe: { domain: 'system', debug: options.debug, optLevel: options.optLevel, projectRoot: biosSourcePath, toolchain },
			sourceFiles, scenarioSourceFiles: [] };
		const key = romBuildKey({ target: SYSTEM_ROM_NAME, recipe: system.recipe, inputs: system.inputs.identity });
		const cached = options.force || observeLinked ? undefined : await store.find(SYSTEM_ROM_NAME, system.recipe, key);
		return cached !== undefined ? { artifact: cached, reused: true } : { artifact: await stageUnit(system, stage, SYSTEM_ROM_NAME, key), reused: false };
	}
	const bios = await store.readExport(options.systemRom, `Build the BIOS first: no BIOS build is exported at ${options.systemRom}.`);
	const { target, projectRoot, linkRoot } = options;
	const sourceFiles = collectCartSourceFiles([projectRoot]).filter(path => !path.endsWith(SCENARIO_TEST_SOURCE_SUFFIX));
	const debugSources = options.debug && sourceFiles.length !== 0;
	const scenarioSourceFiles = debugSources ? collectScenarioTestSourceFiles(projectRoot) : [];
	const testRoots = debugSources ? collectCartSourceFiles(['tests/guest']) : [];
	const roots = debugSources ? [...libraryRoots, join('tests', projectRoot)] : libraryRoots;
	const modules = indexLuaLibraryFiles([...collectCartSourceFiles(roots), ...testRoots], process.cwd());
	const cart: PreparedUnit = { inputs: await prepareRomInputs(linkRoot === undefined ? [] : [linkRoot], sourceFiles, options.inputAccess,
		{ modules, scenarios: scenarioSourceFiles, testRoots }, options.manifest, options.attachments),
		recipe: { domain: 'cart', debug: options.debug, optLevel: options.optLevel, projectRoot, toolchain },
		sourceFiles, scenarioSourceFiles, linkRoot };
	const cartKey = romBuildKey({ target, recipe: cart.recipe, inputs: cart.inputs.identity, systemId: bios.id });
	if (!options.force && !observeLinked) {
		const cached = await store.find(target, cart.recipe, cartKey);
		if (cached !== undefined) {
			progress({ type: 'phase', message: 'Unchanged inputs and recipe' });
			return { artifact: cached, reused: true };
		}
	}
	const systemRom = await readFile(join(store.directory(bios.id), bios.outputs.find(output => output.file.endsWith('.rom'))!.file));
	return { artifact: await stageUnit(cart, stage, target, cartKey, { id: bios.id, bytes: systemRom }), reused: false };

	async function stageUnit(unit: PreparedUnit, root: string, target: string, key: string, bios?: { id: string; bytes: Uint8Array }) {
		const { compileSystem, compileCart } = await import('./compile');
		const prefix = bios === undefined ? 'system/' : '';
		const directory = join(root, prefix);
		const { rom, index } = bios === undefined
			? await compileSystem(unit, directory, progress, observeLinked)
			: await compileCart(unit, directory, target, bios.bytes, progress, observeLinked);
		await writeFile(join(directory, 'index.bin'), index);
		const outputs = [
			{ file: prefix + rom.file, digest: rom.digest },
			{ file: prefix + 'index.bin', digest: createHash('sha256').update(index).digest('hex') },
		];
		for (const path of unit.inputs.attachments) {
			const file = unit.inputs.files.get(path)!;
			await writeFile(join(directory, basename(path)), file.bytes);
			outputs.push({ file: prefix + basename(path), digest: file.digest });
		}
		const result = { key, target, recipe: unit.recipe, inputs: unit.inputs.identity, outputs, systemId: bios?.id };
		return { id: romBuildKey(result), ...result };
	}
}
