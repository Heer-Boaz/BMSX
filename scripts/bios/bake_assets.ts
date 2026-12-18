import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { encodeBinary } from '../../machine/ts/common/serializer/binencoder';
import { buildPayloadDataObjects } from '../../toolchain/ts/rompack/payload_object';
import { romAssetSymbolName } from '../../toolchain/ts/rompack/asset_symbols';
import { biosResPath, biosSourcePath, prepareRomInputs } from '../rompacker/build_inputs';
import { createTextureAtlases, generateRomAssets, getResMetaList, getResourcesList } from '../rompacker/rombuilder';

// The BIOS's data is pre-baked: this script converts machine/bios/res once into the object file
// machine/bios/obj/system_assets.o and the module machine/bios/system_assets.lua that declares its
// symbols. Both are committed; the BIOS build links them and runs no converter.
const OBJECT_PATH = join(biosSourcePath, 'obj', 'system_assets.o');
const MODULE_PATH = join(biosSourcePath, 'system_assets.lua');

async function main(): Promise<void> {
	const report = () => {};
	const inputs = await prepareRomInputs([biosResPath], [], { kind: 'filesystem' });
	const resources = await getResourcesList(await getResMetaList(inputs, { domain: 'system', extraLuaFiles: [], virtualRoot: biosSourcePath }, report));
	await createTextureAtlases(resources, report);
	// The system texture (a GP0 upload stream) and the terminal's glyph coordinates in it.
	const bins = (await generateRomAssets(resources, report)).filter(asset => asset.type === 'bin');
	const [object] = buildPayloadDataObjects(bins);
	await writeFile(OBJECT_PATH, encodeBinary(object));
	const names = bins.map(asset => romAssetSymbolName('bin', asset.resid));
	await writeFile(MODULE_PATH, [
		'-- Written by scripts/bios/bake_assets.ts from machine/bios/res with obj/system_assets.o.',
		'module<const>',
		...names.map(name => `local ${name}<extern>`),
		'return {',
		...bins.map((asset, index) => `\t${names[index]} = ${names[index]},\n\t${names[index]}_len = ${asset.buffer!.byteLength},`),
		'}',
		'',
	].join('\n'));
}

main().catch(error => { process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`); process.exitCode = 1; });
