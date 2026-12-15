import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

import { createCanvas } from 'canvas';
import { encode } from 'fast-png';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { layoutRomAssetPayloads } from '../../toolchain/ts/rompack/asset_layout';
import type { RomAsset } from '../../toolchain/ts/rompack/assets';
import { loadRomAssetList } from '../../toolchain/ts/rompack/loader';
import { decodeRomAssetImage } from '../../toolchain/ts/rompack/asset_image';
import {
	decodeGxTextureImage,
	encodeDirect16GxTexture,
	encodePalette4GxTexture,
	gxTextureFitsPalette4,
} from '../../toolchain/ts/rompack/gx_texture_codec';
import { gxImagePage } from '../../toolchain/ts/rompack/gp0_encode';
import { GX_GPU_TEXTURE_MODE_PALETTE4, GX_GPU_TEXTURE_MODE_PALETTE8, GX_GPU_TEXTURE_MODE_DIRECT16 } from '../../machine/ts/spec/gx/gp0';
import { layoutRomPrefix } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { buildAssetModalView } from '../../scripts/rominspector/asset_modal_view';
import { resolveTextureAtlasName } from '../../scripts/rompacker/atlasbuilder';
import { decodeImgDecStream, encodeImgDecStream } from '../../toolchain/ts/rompack/imgdec_codec';
import {
	buildRomBlua32Tail,
	createTextureAtlases,
	finalizeRompack,
	generateRomAssets,
	getResourcesList,
	parseImageMeta,
} from '../../scripts/rompacker/rombuilder';
import type { ImageResource, Resource, TextureAtlasResource } from '../../scripts/rompacker/rompacker.rompack';
import { GX_SYSTEM_TEXTURE_ATLAS_NAME } from '../../scripts/rompacker/texture_atlas_contract';

const PACKED_TEXTURE_ROM_ROOT = join(process.cwd(), 'tmp', 'gx-texture-rom-contract-test');

test('system and cart producers resolve distinct named atlases', () => {
	assert.equal(
		resolveTextureAtlasName('/workspace/system/font.png', ['/workspace/system'], undefined),
		GX_SYSTEM_TEXTURE_ATLAS_NAME,
	);
	assert.equal(
		resolveTextureAtlasName('/workspace/cart/player@atlas=gameplay.png', ['/workspace/system'], 'gameplay'),
		'gameplay',
	);
	assert.throws(
		() => resolveTextureAtlasName('/workspace/cart/player.png', ['/workspace/system'], undefined),
		/must declare a named @atlas=<name>/,
	);
});

test('direct16 production emits destination-free RGB555 STP words', () => {
	const texture = encodeDirect16GxTexture(3, 1, new Uint8ClampedArray([
		0xff, 0x00, 0x00, 0xff,
		0xff, 0xff, 0xff, 0x00,
		0x00, 0x00, 0xff, 0xff,
	]));

	assert.equal(texture.wordWidth, 3);
	assert.equal(texture.height, 1);
	assert.deepEqual(Array.from(texture.words), [
		0x1f, 0x80, 0x00, 0x00,
		0x00, 0xfc, 0x00, 0x00,
	]);
});

test('palette4 production keeps packed texels and the CLUT in one destination-free payload', () => {
	const texture = encodePalette4GxTexture(4, 1, new Uint8ClampedArray([
		0x00, 0x00, 0x00, 0x00,
		0xff, 0x00, 0x00, 0xff,
		0x00, 0xff, 0x00, 0xff,
		0x00, 0x00, 0xff, 0xff,
	]));

	assert.equal(texture.wordWidth, 1);
	assert.deepEqual(Array.from(texture.words.subarray(0, 12)), [
		0x10, 0x32, 0x00, 0x00,
		0x00, 0x00, 0x1f, 0x80,
		0xe0, 0x83, 0x00, 0xfc,
	]);
});

test('ROM inspection decodes raw system textures and decompressed cart texture streams', () => {
	const direct = encodeDirect16GxTexture(1, 1, new Uint8ClampedArray([0xff, 0x00, 0x00, 0xff]));
	const directImgDec = encodeImgDecStream(direct.words);
	const directMeta = {
		width: 1,
		height: 1,
		textureU: 0,
		textureV: 0,
	};
	assert.deepEqual(
		Array.from(decodeGxTextureImage(direct.words, direct, directMeta).rgba),
		[255, 0, 0, 255],
	);
	assert.deepEqual(
		Array.from(decodeGxTextureImage(decodeImgDecStream(directImgDec, direct.textureWordCount + direct.clutWordCount), direct, directMeta).rgba),
		[255, 0, 0, 255],
	);

	const palette = encodePalette4GxTexture(4, 1, new Uint8ClampedArray([
		0x00, 0x00, 0x00, 0x00,
		0xff, 0x00, 0x00, 0xff,
		0x00, 0xff, 0x00, 0xff,
		0x00, 0x00, 0xff, 0xff,
	]));
	const paletteImgDec = encodeImgDecStream(palette.words);
	const paletteMeta = {
		width: 1,
		height: 1,
		textureU: 2,
		textureV: 0,
	};
	assert.deepEqual(
		Array.from(decodeGxTextureImage(decodeImgDecStream(paletteImgDec, palette.textureWordCount + palette.clutWordCount), palette, paletteMeta).rgba),
		[0, 255, 0, 255],
	);
});

test('palette4 production rejects a seventeenth RGB555 STP color', () => {
	const rgba = new Uint8ClampedArray(17 * 4);
	for (let color = 0; color < 17; color += 1) {
		const offset = color * 4;
		rgba[offset] = color << 3;
		rgba[offset + 3] = 0xff;
	}
	assert.throws(
		() => encodePalette4GxTexture(17, 1, rgba),
		/more than 16 RGB555\/STP colors/,
	);
});

test('image annotations retain only semantic collision and atlas metadata', () => {
	assert.deepEqual(
		parseImageMeta('intro@atlas=story@cc'),
		{
			sanitizedName: 'intro',
			collisionType: 'concave',
			targetAtlasName: 'story',
			palette8: false,
		},
	);
});

test('palette8 atlas preserves duplicate pens, transparency and independent palettes through IMGDEC', async () => {
	const inputs: Resource[] = [{ type: 'atlas', id: 1, name: 'dyes' }];
	for (const [id, red] of [255, 0, 255].entries()) {
		const { sanitizedName, ...meta } = parseImageMeta(`kit${id}@atlas=dyes@palette8`);
		const buffer = encode({ width: 3, height: 2, channels: 1, depth: 2,
			palette: [[0, 0, 0, 0], [red, 0, 0, 255], [red, 0, 0, 255]],
			data: Uint8Array.of(0b01100000, 0b00100100) });
		inputs.push({ type: 'image', id, name: sanitizedName, ...meta, buffer: Buffer.from(buffer) });
	}
	const resources = await getResourcesList(inputs);
	await createTextureAtlases(resources);
	const assets = await generateRomAssets(resources);
	const atlas = assets.find(a => a.type === 'texture')!;
	const meta = atlas.texturemeta!;
	assert.equal(meta.clut_word_count, 2 * 128);
	const bytes = decodeImgDecStream(atlas.buffer!, meta.texture_word_count + meta.clut_word_count);
	const images = assets.filter(a => a.type === 'image').map(a => a.imgmeta!);
	assert.equal(images[0].gx_clut_row, images[2].gx_clut_row);
	assert.notEqual(images[0].gx_clut_row, images[1].gx_clut_row);
	atlas.start = 0;
	atlas.end = atlas.buffer!.length;
	const cache = new Map<string, Uint8Array>();
	const preview = decodeRomAssetImage(atlas.buffer!, assets, atlas, cache);
	for (const asset of assets.filter(a => a.type === 'image')) {
		const crop = decodeRomAssetImage(atlas.buffer!, assets, asset, cache);
		const { texture_u, texture_v } = asset.imgmeta!;
		for (let y = 0; y < crop.height; y++) {
			const start = ((texture_v + y) * preview.width + texture_u) * 4;
			assert.deepEqual(preview.rgba.subarray(start, start + crop.width * 4),
				crop.rgba.subarray(y * crop.width * 4, (y + 1) * crop.width * 4));
		}
	}
	// Recolour just the second of two previously identical reds.
	const palette = new DataView(bytes.buffer, bytes.byteOffset + 4 * meta.texture_word_count);
	palette.setUint16(images[0].gx_clut_row! * 512 + 4, 0x83e0, true);
	for (const [i, image] of images.entries()) {
		const { rgba } = decodeGxTextureImage(bytes, { mode: meta.mode, wordWidth: meta.word_width, height: meta.height },
			{ width: image.width, height: image.height, textureU: image.texture_u, textureV: image.texture_v, clutRow: image.gx_clut_row });
		const first = [i === 1 ? 0 : 255, 0, 0, 255], second = [0, i === 1 ? 0 : 255, 0, 255];
		assert.deepEqual([...rgba], [...first, ...second, 0, 0, 0, 0, 0, 0, 0, 0, ...second, ...first]);
	}
});

test('palette8 keeps the highest index on odd-width scanlines and never quantizes RGBA into a requested palette', async () => {
	const palette = Array.from({ length: 256 }, (_, i) => [i, 0, 0]);
	const buffer = encode({ width: 1, height: 3, channels: 1, depth: 8, palette, data: Uint8Array.of(255, 0, 128) });
	const source: ImageResource = { type: 'image', id: 1, name: 'indexed', targetAtlasName: 'inks',
		palette8: true, collisionType: 'aabb', buffer: Buffer.from(buffer) };
	const resources = await getResourcesList([source, { type: 'atlas', id: 2, name: 'inks' }]);
	await createTextureAtlases(resources);
	const texture = (resources[1] as TextureAtlasResource).gxTexture!;
	assert.deepEqual([...texture.words.subarray(0, 8)], [255, 0, 0, 0, 128, 0, 0, 0]);
	const rgba = createCanvas(1, 1).toBuffer('image/png');
	await assert.rejects(getResourcesList([{ ...source, buffer: rgba }]), /indexed PNG/);
	const mixed = await getResourcesList([source, { ...source, name: 'auto', palette8: false, buffer: rgba },
		{ type: 'atlas', id: 2, name: 'inks' }]);
	await assert.rejects(createTextureAtlases(mixed), /mixes @palette8/);
});

test('palette4 admission is selected only when the native GX palette is lossless', () => {
	const rgba = new Uint8ClampedArray(17 * 4);
	for (let color = 0; color < 17; color += 1) {
		const offset = color * 4;
		rgba[offset] = color << 3;
		rgba[offset + 3] = 0xff;
	}
	assert.equal(gxTextureFitsPalette4(rgba.subarray(0, 16 * 4)), true);
	assert.equal(gxTextureFitsPalette4(rgba), false);
});

test('a packed cart texture resolves through the ROM loader and inspector', async () => {
	const firstCanvas = createCanvas(16, 16);
	const firstContext = firstCanvas.getContext('2d');
	firstContext.fillStyle = '#ff0000';
	firstContext.fillRect(0, 0, 16, 16);
	const secondCanvas = createCanvas(16, 16);
	const secondContext = secondCanvas.getContext('2d');
	secondContext.fillStyle = '#00ff00';
	secondContext.fillRect(0, 0, 16, 16);
	const group: TextureAtlasResource = {
		type: 'atlas',
		name: 'story',
		id: 1,
	};
	const first: ImageResource = {
		type: 'image',
		name: 'first',
		id: 2,
		collisionType: 'aabb',
		targetAtlasName: 'story',
		img: firstCanvas as unknown as ImageResource['img'],
	};
	const second: ImageResource = {
		type: 'image',
		name: 'second',
		id: 3,
		collisionType: 'aabb',
		targetAtlasName: 'story',
		img: secondCanvas as unknown as ImageResource['img'],
	};
	const resources: Resource[] = [group, first, second];

	await createTextureAtlases(resources);
	assert.ok(group.gxTexture);
	assert.equal(group.gxTexture.mode, GX_GPU_TEXTURE_MODE_PALETTE4);
	assert.deepEqual([first.textureU, first.textureV], [0, 0]);
	assert.deepEqual([second.textureU, second.textureV], [16, 0]);

	const assets = await generateRomAssets(resources);
	const textureId = 'story';
	assert.deepEqual(assets.map(asset => asset.resid), [textureId, 'first', 'second']);
	const texture = assets[0];
	assert.equal(texture.type, 'texture');
	assert.deepEqual(texture.texturemeta, {
		mode: group.gxTexture.mode,
		word_width: group.gxTexture.wordWidth,
		height: group.gxTexture.height,
		texture_word_count: group.gxTexture.textureWordCount,
		clut_word_count: group.gxTexture.clutWordCount,
	});
	assert.equal(assets[1].imgmeta!.gx_atlas_id, textureId);
	assert.equal(assets[2].imgmeta!.gx_atlas_id, textureId);
	const payloadLayout = layoutRomAssetPayloads(assets, true);
	assert.equal(payloadLayout.entries[0].start, payloadLayout.ranges[0].start);
	assert.equal(payloadLayout.entries[0].end, payloadLayout.ranges[0].end);
	assert.equal(payloadLayout.entries[1].model_texture_start, undefined);
	assert.equal(payloadLayout.entries[2].model_texture_start, undefined);

	await rm(PACKED_TEXTURE_ROM_ROOT, { recursive: true, force: true });
	try {
		const cartPrefix = layoutRomPrefix(assets, true, {
			hardware: [{ type: 'rom' }],
		});
		const systemEntrySource = 'module<entry>\nreturn 0';
		const systemExecutableSources: RomAsset[] = [{
			type: 'lua',
			resid: 'entry',
			buffer: Buffer.from(systemEntrySource),
			program_module: true,
			source_path: 'entry.lua',
		}];
		const systemBlua32 = buildRomBlua32Tail(systemExecutableSources, {
			generatedLuaModules: [],
			includeDiagnostics: true,
			includeSymbols: true,
			optLevel: 3,
			includeSources: false,
			domain: 'system',
			ramByteCount: 0x00400000,
			publicModules: [],
		});
		await finalizeRompack('texture-contract-system', {
			debug: false,
			blua32: systemBlua32,
			outputDirectory: PACKED_TEXTURE_ROM_ROOT,
		});
		const systemRom = await readFile(join(PACKED_TEXTURE_ROM_ROOT, 'texture-contract-system.rom'));
		const biosImports = readBlua32BiosImports(systemRom);

		const cartEntrySource = 'module<entry>\nreturn 0';
		const cartExecutableSources: RomAsset[] = [{
			type: 'lua',
			resid: 'cart',
			buffer: Buffer.from(cartEntrySource),
			program_module: true,
			source_path: 'cart.lua',
		}];
		const cartBlua32 = buildRomBlua32Tail(cartExecutableSources, {
			generatedLuaModules: [],
			includeDiagnostics: true,
			includeSymbols: true,
			optLevel: 3,
			imageOffset: cartPrefix.nextOffset,
			domain: 'cart',
			ramByteCount: 0x00400000,
			biosImports,
		});
		const { index: indexBytes } = await finalizeRompack('texture-contract', {
			debug: false,
			blua32: cartBlua32,
			layout: cartPrefix,
			outputDirectory: PACKED_TEXTURE_ROM_ROOT,
		});
		const rom = await readFile(join(PACKED_TEXTURE_ROM_ROOT, 'texture-contract.rom'));
		const loaded = await loadRomAssetList(rom, 'cart', indexBytes);
		const loadedTexture = loaded.entries.find(asset => asset.type === 'texture')!;
		const loadedFirst = loaded.entries.find(asset => asset.resid === first.name)!;
		const loadedSecond = loaded.entries.find(asset => asset.resid === second.name)!;
		assert.equal(loadedTexture.resid, textureId);
		assert.deepEqual(loadedTexture.texturemeta, texture.texturemeta);
		assert.equal(loadedFirst.imgmeta!.gx_atlas_id, textureId);
		assert.equal(loadedSecond.imgmeta!.gx_atlas_id, textureId);
		assert.deepEqual(loadedFirst.imgmeta, assets[1].imgmeta);
		assert.deepEqual(loadedSecond.imgmeta, assets[2].imgmeta);

		const decodedTexture = new Map<string, Uint8Array>();
		const modalContext = {
			rombin: rom,
			imageBase: biosImports.base,
			assetList: loaded.entries,
			index: { ...loaded, cart_manifest: null },
			decodedTexture,
			manifest: null,
			projectRootPath: null,
			formatByteSize: (size: number) => `${size} bytes`,
			modalWidth: 80,
			modalHeight: 24,
			previewZoom: 1,
		};
		const firstView = await buildAssetModalView(loadedFirst, modalContext);
		const secondView = await buildAssetModalView(loadedSecond, modalContext);
		assert.deepEqual(Array.from(firstView.previewSections[0].rgba.subarray(0, 4)), [255, 0, 0, 255]);
		assert.deepEqual(Array.from(secondView.previewSections[0].rgba.subarray(0, 4)), [0, 255, 0, 255]);
		assert.ok(loadedFirst.collision_bin_start !== undefined);
		assert.equal(Object.hasOwn(loadedFirst.imgmeta, 'hitpolygons'), false);
		assert.ok(firstView.previewSections[1].rgba.some(channel => channel !== 0));
		const removedView = await buildAssetModalView({ resid: first.name, type: 'image', op: 'delete' }, modalContext);
		assert.equal(removedView.previewSections.length, 0);
	} finally {
		await rm(PACKED_TEXTURE_ROM_ROOT, { recursive: true, force: true });
	}
});

test('GX image pages address the second column in units of 64 VRAM words', () => {
	assert.equal(gxImagePage(GX_GPU_TEXTURE_MODE_PALETTE4, 256, 768), 0x811);
	assert.equal(gxImagePage(GX_GPU_TEXTURE_MODE_PALETTE8, 256, 768), 0x892);
	assert.equal(gxImagePage(GX_GPU_TEXTURE_MODE_DIRECT16, 256, 768), 0x914);
});
