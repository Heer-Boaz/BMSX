import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { encodeBinary } from 'bmsx/common/serializer/binencoder';
import type { BuildReporter } from 'bmsx/scripts/lib/build_reporter';
import { resolveReadPath, type FileAccess } from 'bmsx/scripts/lib/file_access';
import type { RomArtifactStore, PreparedRomArtifact } from 'bmsx/scripts/rompacker/artifacts';
import { prepareCartLink } from 'bmsx/scripts/rompacker/build';
import { toolchainIdentity } from 'bmsx/scripts/rompacker/system_build';
import { collectCartSourceFiles } from 'bmsx/scripts/rompacker/cart_source_files';
import { SCENARIO_TEST_SOURCE_SUFFIX } from 'bmsx/toolchain/ts/rompack/scenario_test';
import { buildRomAssetEntries } from './asset_entries';
import { cartlibIdentity } from './cartlib_identity';
import { buildRomAssetSymbolModule, DATA_SOURCE_PATH } from './asset_symbols';
import { createTextureAtlases, generateRomAssets, getResMetaList, getResourcesList } from './convert';
import { buildRomDataObjects } from './data_objects';
import { captureAssetInputs } from './inputs';
import { CART_RESOURCES_FILE, type CartResources } from './resources';

/** Where cartlib's build writes a cart's converted assets, in the cart's project. */
export const CART_ASSETS_DIRECTORY = '.bmsx/assets';
const INPUTS_FILE = 'inputs';

/** Convert the cart's `res` folder into data objects, the asset module (for a cart with a program) and
 * `resources.bin` under `<project>/.bmsx/assets`, unless that folder holds the conversion of these
 * inputs already. Returns the folder: the link takes its Lua and objects. */
export async function convertCartAssets(projectRoot: string, access: FileAccess, progress: BuildReporter): Promise<string> {
	const directory = join(projectRoot, CART_ASSETS_DIRECTORY);
	progress({ type: 'phase', message: 'Capture assets' });
	const inputs = await captureAssetInputs(join(projectRoot, 'res'), access);
	const executable = collectCartSourceFiles([projectRoot]).some(path => !path.endsWith(SCENARIO_TEST_SOURCE_SUFFIX));
	// A conversion runs cartlib's tools on the toolchain's formats.
	const identity = createHash('sha256').update(JSON.stringify([inputs.identity, executable, cartlibIdentity(access), toolchainIdentity(access)])).digest('hex');
	const inputsFile = join(directory, INPUTS_FILE);
	if (existsSync(inputsFile) && await readFile(inputsFile, 'utf8') === identity) return directory;
	progress({ type: 'phase', message: 'Convert assets' });
	const resources = await getResourcesList(await getResMetaList(inputs, projectRoot, progress));
	await createTextureAtlases(resources, progress);
	const entries = buildRomAssetEntries(await generateRomAssets(resources, executable, progress), true);
	await rm(directory, { recursive: true, force: true });
	await mkdir(directory, { recursive: true });
	const objects = buildRomDataObjects(entries);
	for (let index = 0; index < objects.length; index += 1) await writeFile(join(directory, `assets_${index}.o`), encodeBinary(objects[index]));
	if (executable) await writeFile(join(directory, DATA_SOURCE_PATH), buildRomAssetSymbolModule(entries));
	const index: CartResources = { resources: entries.map(({ buffer: _payload, collision_bin_buffer: _collision, model_texture_buffer: _images, ...entry }) => entry) };
	await writeFile(join(directory, CART_RESOURCES_FILE), encodeBinary(index));
	await writeFile(inputsFile, identity);
	return directory;
}

export type CartBuildOptions = {
	target: string; projectRoot: string; systemRom?: string;
	debug: boolean; optLevel: 0 | 1 | 2 | 3; force: boolean; inputAccess: FileAccess;
};

/** Where a cart keeps the artwork its build publishes with the ROM: covers and icons for the hosts' menus. */
const ARTWORK_DIRECTORY = 'artwork';

/** A cart's build: its assets converted, then BMSX's link of its Lua and objects against the BIOS.
 * Every file in `<project>/artwork` is published with the build. */
export async function prepareCartBuild(options: CartBuildOptions, store: RomArtifactStore, stage: string, progress: BuildReporter): Promise<PreparedRomArtifact> {
	const linkRoot = await convertCartAssets(options.projectRoot, options.inputAccess, progress);
	const artwork = join(options.projectRoot, ARTWORK_DIRECTORY);
	const attachments = [{ file: CART_RESOURCES_FILE, path: join(linkRoot, CART_RESOURCES_FILE) }];
	if (existsSync(resolveReadPath(options.inputAccess, artwork))) {
		for (const file of (await readdir(resolveReadPath(options.inputAccess, artwork))).sort()) {
			attachments.push({ file: `${ARTWORK_DIRECTORY}/${file}`, path: join(artwork, file) });
		}
	}
	return prepareCartLink({ ...options, manifest: join(options.projectRoot, 'res', 'manifest', 'manifest.rommanifest'), linkRoot,
		attachments }, store, stage, progress);
}

