import type { BuildReporter } from '../lib/build_reporter';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { romBuildKey, type PreparedRomArtifact, type RomArtifactStore } from './artifacts';
import { prepareRomInputs } from './build_inputs';
import { readCartLuaLibraries } from './lua_inputs';
import { collectCartSourceFiles } from './cart_source_files';
import { collectScenarioTestSourceFiles } from './scenario_test_sources';
import { SCENARIO_TEST_SOURCE_SUFFIX } from '../../toolchain/ts/rompack/scenario_test';
import type { LinkedImageObserver } from './rombuilder';
import { stageUnit, type PreparedUnit } from './stage';
import { prepareSystemBuild, toolchainIdentity, type SystemBuildOptions } from './system_build';

/** A cart is its project's Lua, the Lua and objects under its link root (made by tools that run
 * before the link) and its ROM manifest, linked against the BIOS build exported at `systemRom`.
 * `attachments` are published with the build, unread, for the tools that made them. */
export type CartBuildSelection = { domain: 'cart'; target: string; projectRoot: string; manifest: string; linkRoot?: string;
	attachments?: readonly string[]; systemRom: string };
export type MediaBuildOptions = SystemBuildOptions & ({ domain: 'system' } | CartBuildSelection);

/** A BIOS build compiles the BIOS; a cart build links against the BIOS build exported at `systemRom`. */
export async function prepareMediaBuild(options: MediaBuildOptions, store: RomArtifactStore, stage: string, progress: BuildReporter, observeLinked?: LinkedImageObserver): Promise<PreparedRomArtifact> {
	progress({ type: 'phase', message: 'Capture inputs' });
	if (options.domain === 'system') return prepareSystemBuild(options, store, stage, progress, observeLinked);
	const bios = await store.readExport(options.systemRom, `Build the BIOS first: no BIOS build is exported at ${options.systemRom}.`);
	const { target, projectRoot, linkRoot } = options;
	const sourceFiles = collectCartSourceFiles([projectRoot]).filter(path => !path.endsWith(SCENARIO_TEST_SOURCE_SUFFIX));
	const debugSources = options.debug && sourceFiles.length !== 0;
	const scenarioSourceFiles = debugSources ? collectScenarioTestSourceFiles(projectRoot) : [];
	const cart: PreparedUnit = { inputs: await prepareRomInputs(linkRoot === undefined ? [] : [linkRoot], sourceFiles, options.inputAccess,
		{ libraries: readCartLuaLibraries(projectRoot), scenarios: scenarioSourceFiles }, options.manifest, options.attachments),
		recipe: { domain: 'cart', debug: options.debug, optLevel: options.optLevel, projectRoot, toolchain: toolchainIdentity(options.inputAccess) },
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
	return { artifact: await stageUnit(cart, stage, target, cartKey, progress, observeLinked, { id: bios.id, bytes: systemRom }), reused: false };
}
