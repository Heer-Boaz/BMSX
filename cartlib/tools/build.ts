import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { encodeBinary } from 'bmsx-sdk/common/serializer/binencoder';
import type { BuildReporter } from 'bmsx-sdk/scripts/lib/build_reporter';
import type { FileAccess } from 'bmsx-sdk/scripts/lib/file_access';
import { collectCartSourceFiles } from 'bmsx-sdk/scripts/rompacker/cart_source_files';
import { buildRomAssetEntries } from './asset_entries';
import { converterIdentity } from './converter_identity';
import { buildRomAssetSymbolModule, DATA_SOURCE_PATH } from './asset_symbols';
import { createTextureAtlases, generateRomAssets, getResMetaList, getResourcesList } from './convert';
import { buildRomDataObjects } from './data_objects';
import { captureAssetInputs } from './inputs';
import { CART_RESOURCES_FILE, type CartResources } from './resources';

const INPUTS_FILE = 'inputs';

/** Convert the cart's `res` folder into data objects and the asset module (for a cart with a program) for the
 * link, under `<directory>/link`, and `resources.bin` to attach to the ROM, under `<directory>/attach`, unless
 * the directory holds the conversion of these inputs already. */
export async function convertCartAssets(projectRoot: string, directory: string, access: FileAccess, progress: BuildReporter): Promise<void> {
	progress({ type: 'phase', message: 'Capture assets' });
	const inputs = await captureAssetInputs(join(projectRoot, 'res'), access);
	const executable = collectCartSourceFiles([projectRoot]).length !== 0;
	const identity = createHash('sha256').update(JSON.stringify([inputs.identity, executable, converterIdentity()])).digest('hex');
	const inputsFile = join(directory, INPUTS_FILE);
	if (existsSync(inputsFile) && await readFile(inputsFile, 'utf8') === identity) return;
	progress({ type: 'phase', message: 'Convert assets' });
	const resources = await getResourcesList(await getResMetaList(inputs, projectRoot, progress));
	await createTextureAtlases(resources, progress);
	const entries = buildRomAssetEntries(await generateRomAssets(resources, executable, progress), true);
	await rm(directory, { recursive: true, force: true });
	const link = join(directory, 'link'), attach = join(directory, 'attach');
	await mkdir(link, { recursive: true });
	await mkdir(attach);
	const objects = buildRomDataObjects(entries);
	for (let index = 0; index < objects.length; index += 1) await writeFile(join(link, `assets_${index}.o`), encodeBinary(objects[index]));
	if (executable) await writeFile(join(link, DATA_SOURCE_PATH), buildRomAssetSymbolModule(entries));
	const index: CartResources = { resources: entries.map(({ buffer: _payload, collision_bin_buffer: _collision, model_texture_buffer: _images, ...entry }) => entry) };
	await writeFile(join(attach, CART_RESOURCES_FILE), encodeBinary(index));
	await writeFile(inputsFile, identity);
}
