import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import type { BuildReporter } from '../lib/build_reporter';
import { resolveReadPath, type FileAccess } from '../lib/file_access';
import { romBuildKey, type PreparedRomArtifact, type RomArtifactStore } from './artifacts';
import { getRomManifest, prepareRomInputs } from './build_inputs';
import { readCartLuaLibraries } from './lua_inputs';
import { collectCartSourceFiles } from './cart_source_files';
import { collectScenarioTestSourceFiles } from './scenario_test_sources';
import { SCENARIO_TEST_SOURCE_SUFFIX } from '../../toolchain/ts/rompack/scenario_test';
import type { LinkedImageObserver } from './rombuilder';
import { reattach, stageUnit, type PreparedUnit, type RomAttachment } from './stage';
import { toolchainBios, toolchainIdentity } from './system_build';

/** A cart is its project's Lua, the Lua and objects under its link root (made by tools that run
 * before the link) and its ROM manifest, linked against the toolchain's BIOS or the BIOS ROM at
 * `systemRom`. Each attached file is published in the ROM's companion folder under its name,
 * each attached folder's files under its name there; attachments are no input of the compilation. */
export type CartLinkOptions = { projectRoot: string; manifest: string; linkRoot?: string;
	attachments: readonly string[]; systemRom?: string;
	debug: boolean; optLevel: 0 | 1 | 2 | 3; force: boolean; inputAccess: FileAccess };

/** An attached file is published under its name, an attached folder's files under the folder's name. */
async function readAttachments(access: FileAccess, paths: readonly string[]): Promise<RomAttachment[]> {
	const files = paths.flatMap(path => {
		const directory = resolveReadPath(access, path);
		if (!statSync(directory).isDirectory()) return [{ file: basename(path), path: directory }];
		return readdirSync(directory, { recursive: true, withFileTypes: true }).map(entry => join(entry.parentPath, entry.name))
			.filter(file => statSync(file).isFile()).sort().map(file => ({ file: join(basename(path), relative(directory, file)), path: file }));
	});
	return Promise.all(files.map(async ({ file, path }) => {
		// The companion folder holds the build's index under this name.
		if (file === 'index.bin') throw new Error(`An attachment cannot be named index.bin: ${path}.`);
		const bytes = await readFile(path);
		return { file, bytes, digest: createHash('sha256').update(bytes).digest('hex') };
	}));
}

export async function prepareCartLink(options: CartLinkOptions, store: RomArtifactStore, stage: string, progress: BuildReporter, observeLinked?: LinkedImageObserver): Promise<PreparedRomArtifact> {
	progress({ type: 'phase', message: 'Capture inputs' });
	// The BIOS is an input like any other: its bytes key the build and, when it compiles, the link reads its imports.
	const system = options.systemRom ?? toolchainBios(options.debug), bios = await readFile(system);
	const { projectRoot, linkRoot } = options;
	const sourceFiles = collectCartSourceFiles([projectRoot]).filter(path => !path.endsWith(SCENARIO_TEST_SOURCE_SUFFIX));
	const debugSources = options.debug && sourceFiles.length !== 0;
	const scenarioSourceFiles = debugSources ? collectScenarioTestSourceFiles(projectRoot) : [];
	const cart: PreparedUnit = { inputs: await prepareRomInputs(linkRoot === undefined ? [] : [linkRoot], sourceFiles, options.inputAccess,
		{ libraries: readCartLuaLibraries(projectRoot), scenarios: scenarioSourceFiles }, options.manifest),
		recipe: { domain: 'cart', debug: options.debug, optLevel: options.optLevel, projectRoot, toolchain: toolchainIdentity(options.inputAccess) },
		sourceFiles, scenarioSourceFiles, linkRoot };
	// The manifest names the cartridge and so its builds.
	const target = getRomManifest(cart.inputs).shortname;
	const attachments = await readAttachments(options.inputAccess, options.attachments);
	const cartKey = romBuildKey({ target, recipe: cart.recipe, inputs: cart.inputs.identity, bios: createHash('sha256').update(bios).digest('hex') });
	if (!options.force && !observeLinked) {
		const cached = await store.find(target, cart.recipe, cartKey);
		if (cached !== undefined) {
			progress({ type: 'phase', message: 'Unchanged inputs and recipe' });
			return { ...await reattach(store, cached, stage, attachments), system };
		}
	}
	return { artifact: await stageUnit(cart, stage, target, cartKey, progress, observeLinked, bios, attachments), reused: false, system };
}
