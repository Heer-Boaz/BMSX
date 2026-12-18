import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { encodeBinary } from '../../machine/ts/common/serializer/binencoder';
import { buildPayloadDataObjects } from '../../cartlib/tools/payload_object';
import { romAssetSymbolName } from '../../cartlib/tools/asset_symbols';
import { createTextureAtlas } from '../../cartlib/tools/atlasbuilder';
import { encodeDirect16GxTexture } from '../../cartlib/tools/gx_texture_codec';
import { encodeDirect16GxUpload } from '../../cartlib/tools/gp0_encode';
import type { RomAsset } from '../../cartlib/tools/assets';
import { BIOS_IMAGE_PATH, loadSystemImages } from './system_images';
import { biosSourcePath } from '../rompacker/build_inputs';
import { BIOS_TERMINAL_GLYPHS_ASSET_ID, buildBiosTerminalGlyphTable } from './terminal_font';
import { GX_SYSTEM_TEXTURE_ASSET_ID, GX_SYSTEM_TEXTURE_HEIGHT, GX_SYSTEM_TEXTURE_WIDTH, GX_SYSTEM_TEXTURE_X, GX_SYSTEM_TEXTURE_Y } from './system_texture';

// The BIOS's data is pre-baked: this script packs machine/bios/res/img into the fixed system texture
// and writes it, as a GP0 upload with the terminal's glyph coordinates in it, to the object file
// machine/bios/obj/system_assets.o and the module machine/bios/system_assets.lua that declares its
// symbols. Both are committed; the BIOS build links them and runs no converter.
const OBJECT_PATH = join(biosSourcePath, 'obj', 'system_assets.o');
const MODULE_PATH = join(biosSourcePath, 'system_assets.lua');

async function main(): Promise<void> {
	const images = await loadSystemImages([BIOS_IMAGE_PATH]);
	const canvas = createTextureAtlas(images, { maxPixelWidth: GX_SYSTEM_TEXTURE_WIDTH, maxHeight: GX_SYSTEM_TEXTURE_HEIGHT, pageLocal: true });
	const texture = encodeDirect16GxTexture(canvas.width, canvas.height, canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data);
	const bins: RomAsset[] = [
		{ resid: GX_SYSTEM_TEXTURE_ASSET_ID, type: 'bin', buffer: encodeDirect16GxUpload(texture, GX_SYSTEM_TEXTURE_X, GX_SYSTEM_TEXTURE_Y) },
		{ resid: BIOS_TERMINAL_GLYPHS_ASSET_ID, type: 'bin', buffer: buildBiosTerminalGlyphTable(images) },
	];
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
