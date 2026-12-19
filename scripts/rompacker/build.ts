import { readdirSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import type { BuildReporter } from '../lib/build_reporter';
import { resolveReadPath, type FileAccess } from '../lib/file_access';
import { prepareRomInputs } from './build_inputs';
import { readCartLuaLibraries } from './lua_inputs';
import { collectCartSourceFiles } from './cart_source_files';
import { SCENARIO_TEST_SOURCE_SUFFIX } from '../../toolchain/ts/rompack/scenario_test';
import type { PreparedUnit, RomAttachment } from './stage';
import { toolchainBios } from './system_build';

/** A cart is its project's Lua, the Lua and objects under its link root (made by tools that run
 * before the link) and its ROM manifest, linked against the toolchain's BIOS or the BIOS ROM at
 * `systemRom`. Each attached file is published in the ROM's companion folder under its name,
 * each attached folder's files under its name there; attachments are no input of the compilation. */
export type CartLinkOptions = { projectRoot: string; manifest: string; linkRoot?: string;
	attachments: readonly string[]; systemRom?: string;
	debug: boolean; optLevel: 0 | 1 | 2 | 3; inputAccess: FileAccess };

/** An attached file is published under its name, an attached folder's files under the folder's name. */
async function readAttachments(access: FileAccess, paths: readonly string[]): Promise<RomAttachment[]> {
	const files = paths.flatMap(path => {
		const directory = resolveReadPath(access, path);
		if (!statSync(directory).isDirectory()) return [{ file: basename(path), path: directory }];
		return readdirSync(directory, { recursive: true, withFileTypes: true }).map(entry => join(entry.parentPath, entry.name))
			.filter(file => statSync(file).isFile()).sort().map(file => ({ file: join(basename(path), relative(directory, file)), path: file }));
	});
	return Promise.all(files.map(async ({ file, path }) => {
		// The companion folder holds the build's index and the inputs it was linked from under these names.
		if (file === 'index.bin' || file === 'inputs') throw new Error(`An attachment cannot be named ${file}: ${path}.`);
		return { file, bytes: await readFile(path) };
	}));
}

/** Capture what the cart is built from. */
export async function captureCart(options: CartLinkOptions, progress: BuildReporter): Promise<PreparedUnit> {
	progress({ type: 'phase', message: 'Capture inputs' });
	const { projectRoot, linkRoot } = options;
	// The link reads the BIOS's imports.
	const system = options.systemRom ?? toolchainBios(options.debug);
	const projectFiles = collectCartSourceFiles([projectRoot]);
	const sourceFiles = projectFiles.filter(path => !path.endsWith(SCENARIO_TEST_SOURCE_SUFFIX));
	const scenarioSourceFiles = options.debug && sourceFiles.length !== 0 ? projectFiles.filter(path => path.endsWith(SCENARIO_TEST_SOURCE_SUFFIX)) : [];
	const inputs = await prepareRomInputs(linkRoot === undefined ? [] : [linkRoot], [...sourceFiles, ...scenarioSourceFiles], options.inputAccess,
		readCartLuaLibraries(projectRoot), options.manifest);
	// The manifest names the cartridge and so its builds.
	return { inputs, recipe: { domain: 'cart', debug: options.debug, optLevel: options.optLevel, projectRoot }, sourceFiles, scenarioSourceFiles, linkRoot,
		target: inputs.manifest!.shortname, bios: { path: system, bytes: await readFile(system) },
		attachments: await readAttachments(options.inputAccess, options.attachments) };
}
