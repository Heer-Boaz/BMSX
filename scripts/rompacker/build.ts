import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { BuildReporter } from '../lib/build_reporter';
import { resolveReadPath, type FileAccess } from '../lib/file_access';
import { romBuildKey, type PreparedRomArtifact, type RomArtifactStore } from './artifacts';
import { prepareRomInputs } from './build_inputs';
import { readCartLuaLibraries } from './lua_inputs';
import { collectCartSourceFiles } from './cart_source_files';
import { collectScenarioTestSourceFiles } from './scenario_test_sources';
import { SCENARIO_TEST_SOURCE_SUFFIX } from '../../toolchain/ts/rompack/scenario_test';
import type { LinkedImageObserver } from './rombuilder';
import { reattach, stageUnit, type PreparedUnit } from './stage';
import { readToolchainBios, toolchainIdentity } from './system_build';

/** A cart is its project's Lua, the Lua and objects under its link root (made by tools that run
 * before the link) and its ROM manifest, linked against the toolchain's BIOS or the BIOS build
 * exported at `systemRom`. Each attachment's file at `path` is published at `file` in the build, unread,
 * for the tools that made it; attachments are no input of the compilation. */
export type CartLinkOptions = { target: string; projectRoot: string; manifest: string; linkRoot?: string;
	attachments: readonly { file: string; path: string }[]; systemRom?: string;
	debug: boolean; optLevel: 0 | 1 | 2 | 3; force: boolean; inputAccess: FileAccess };

export async function prepareCartLink(options: CartLinkOptions, store: RomArtifactStore, stage: string, progress: BuildReporter, observeLinked?: LinkedImageObserver): Promise<PreparedRomArtifact> {
	progress({ type: 'phase', message: 'Capture inputs' });
	const bios = options.systemRom === undefined ? await readToolchainBios(store, options.debug)
		: await store.readExportRom(options.systemRom, `No BIOS build is exported at ${options.systemRom}.`);
	const { target, projectRoot, linkRoot } = options;
	const sourceFiles = collectCartSourceFiles([projectRoot]).filter(path => !path.endsWith(SCENARIO_TEST_SOURCE_SUFFIX));
	const debugSources = options.debug && sourceFiles.length !== 0;
	const scenarioSourceFiles = debugSources ? collectScenarioTestSourceFiles(projectRoot) : [];
	const cart: PreparedUnit = { inputs: await prepareRomInputs(linkRoot === undefined ? [] : [linkRoot], sourceFiles, options.inputAccess,
		{ libraries: readCartLuaLibraries(projectRoot), scenarios: scenarioSourceFiles }, options.manifest),
		recipe: { domain: 'cart', debug: options.debug, optLevel: options.optLevel, projectRoot, toolchain: toolchainIdentity(options.inputAccess) },
		sourceFiles, scenarioSourceFiles, linkRoot };
	const attachments = await Promise.all(options.attachments.map(async ({ file, path }) => {
		const bytes = await readFile(resolveReadPath(options.inputAccess, path));
		return { file, bytes, digest: createHash('sha256').update(bytes).digest('hex') };
	}));
	const cartKey = romBuildKey({ target, recipe: cart.recipe, inputs: cart.inputs.identity, systemId: bios.id });
	if (!options.force && !observeLinked) {
		const cached = await store.find(target, cart.recipe, cartKey);
		if (cached !== undefined) {
			progress({ type: 'phase', message: 'Unchanged inputs and recipe' });
			return reattach(store, cached, stage, attachments);
		}
	}
	return { artifact: await stageUnit(cart, stage, target, cartKey, progress, observeLinked, bios, attachments), reused: false };
}
