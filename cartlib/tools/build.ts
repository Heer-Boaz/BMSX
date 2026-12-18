import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { encodeBinary } from '../../machine/ts/common/serializer/binencoder';
import type { BuildReporter } from '../../scripts/lib/build_reporter';
import type { FileAccess } from '../../scripts/lib/file_access';
import type { RomArtifactStore, PreparedRomArtifact } from '../../scripts/rompacker/artifacts';
import { prepareMediaBuild } from '../../scripts/rompacker/build';
import { sourceTreeIdentity } from '../../scripts/rompacker/build_state';
import { collectCartSourceFiles } from '../../scripts/rompacker/cart_source_files';
import { SCENARIO_TEST_SOURCE_SUFFIX } from '../../toolchain/ts/rompack/scenario_test';
import { buildRomAssetEntries } from './asset_entries';
import { buildRomAssetSymbolModule, CART_ASSETS_SOURCE_PATH } from './asset_symbols';
import { createTextureAtlases, generateRomAssets, getResMetaList, getResourcesList } from './convert';
import { buildRomDataObjects } from './data_objects';
import { captureAssetInputs } from './inputs';
import { CART_RESOURCES_FILE, type CartResources } from './resources';

/** Where cartlib's build writes a cart's converted assets, in the cart's project. */
export const CART_ASSETS_DIRECTORY = '.bmsx/assets';
const INPUTS_FILE = 'inputs';
/** The code a conversion runs. */
const CONVERTER_ROOTS = ['cartlib/tools', 'machine/ts/common', 'machine/ts/spec', 'toolchain/ts', 'scripts/lib', 'package-lock.json'];

/** Convert the cart's `res` folder into data objects, the asset module (for a cart with a program) and
 * `resources.bin` under `<project>/.bmsx/assets`, unless that folder holds the conversion of these
 * inputs already. Returns the folder: the link takes its Lua and objects. */
export async function convertCartAssets(projectRoot: string, access: FileAccess, progress: BuildReporter): Promise<string> {
	const directory = join(projectRoot, CART_ASSETS_DIRECTORY);
	progress({ type: 'phase', message: 'Capture assets' });
	const inputs = await captureAssetInputs(join(projectRoot, 'res'), access);
	const executable = collectCartSourceFiles([projectRoot]).some(path => !path.endsWith(SCENARIO_TEST_SOURCE_SUFFIX));
	const identity = createHash('sha256').update(JSON.stringify([inputs.identity, executable, sourceTreeIdentity(CONVERTER_ROOTS, access)])).digest('hex');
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
	if (executable) await writeFile(join(directory, CART_ASSETS_SOURCE_PATH), buildRomAssetSymbolModule(entries));
	const index: CartResources = { resources: entries.map(({ buffer: _payload, collision_bin_buffer: _collision, model_texture_buffer: _images, ...entry }) => entry) };
	await writeFile(join(directory, CART_RESOURCES_FILE), encodeBinary(index));
	await writeFile(inputsFile, identity);
	return directory;
}

export type CartBuildOptions = {
	target: string; projectRoot: string; systemRom: string;
	debug: boolean; optLevel: 0 | 1 | 2 | 3; force: boolean; inputAccess: FileAccess;
};

/** A cart's build: its assets converted, then BMSX's link of its Lua and objects against the BIOS. */
export async function prepareCartBuild(options: CartBuildOptions, store: RomArtifactStore, stage: string, progress: BuildReporter): Promise<PreparedRomArtifact> {
	const linkRoot = await convertCartAssets(options.projectRoot, options.inputAccess, progress);
	return prepareMediaBuild({ ...options, domain: 'cart', manifest: join(options.projectRoot, 'res', 'manifest', 'manifest.rommanifest'), linkRoot,
		attachments: [join(linkRoot, CART_RESOURCES_FILE)] }, store, stage, progress);
}

