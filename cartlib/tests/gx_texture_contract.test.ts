import assert from 'node:assert/strict';
import { test } from 'node:test';

import { encode } from 'fast-png';
import { loadRomAssetList } from '../tools/loader';
import { decodeRomAssetImage } from '../tools/asset_image';
import {
	decodeGxTextureImage,
	encodeDirect16GxTexture,
	encodePalette4GxTexture,
	gxTextureFitsPalette4,
} from '../tools/gx_texture_codec';
import { gxImagePage } from '../tools/gp0_encode';
import { GX_GPU_TEXTURE_MODE_PALETTE4, GX_GPU_TEXTURE_MODE_PALETTE8, GX_GPU_TEXTURE_MODE_DIRECT16 } from 'bmsx-sdk/spec/gx/gp0';
import { assetPreview } from '../tools/rominspector/asset_view';
import { decodeImgDecStream, encodeImgDecStream } from '../tools/imgdec_codec';
import { createTextureAtlases, generateRomAssets, getResourcesList, parseAudioMeta, parseImageMeta } from '../tools/convert';
import { buildCart } from './helpers/cart_build';
import { encodePng, filledImage } from './helpers/rgba_image';
import type { ImageResource, Resource, TextureAtlasResource } from '../tools/resource_types';

test('direct16 discards alpha below 128 and keeps visible black as an STP texel', () => {
	const texture = encodeDirect16GxTexture(3, 1, new Uint8Array([
		0xff, 0x00, 0x00, 0xff,
		0xff, 0xff, 0xff, 0x7f,
		0x00, 0x00, 0x00, 0x80,
	]));

	assert.equal(texture.wordWidth, 3);
	assert.equal(texture.height, 1);
	assert.deepEqual(Array.from(texture.words), [
		0x1f, 0x80, 0x00, 0x00,
		0x00, 0x80, 0x00, 0x00,
	]);
});

test('palette4 production keeps packed texels and the CLUT in one destination-free payload', () => {
	const texture = encodePalette4GxTexture(4, 1, new Uint8Array([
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
	const direct = encodeDirect16GxTexture(1, 1, new Uint8Array([0xff, 0x00, 0x00, 0xff]));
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

	const palette = encodePalette4GxTexture(4, 1, new Uint8Array([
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
	const rgba = new Uint8Array(17 * 4);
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
		parseImageMeta('intro@atlas=story@cc', 'intro@atlas=story@cc.png'),
		{
			sanitizedName: 'intro',
			collisionType: 'concave',
			targetAtlasName: 'story',
			palette8: false,
			pivot: undefined,
		},
	);
});

test('an unknown annotation in an image or audio name is refused with its file', () => {
	assert.throws(() => parseImageMeta('eila@pivot=botom', 'res/eila@pivot=botom.png'), /'@pivot=botom'.*'res\/eila@pivot=botom\.png'/);
	assert.throws(() => parseAudioMeta('hit@loop=0', 'res/hit@loop=0.wav'), /'@loop=0'.*'res\/hit@loop=0\.wav'/);
});

test('palette8 atlas preserves duplicate pens, transparency and independent palettes through IMGDEC', async () => {
	const inputs: Resource[] = [{ type: 'atlas', id: 1, name: 'dyes' }];
	for (const [id, red] of [255, 0, 255].entries()) {
		const { sanitizedName, ...meta } = parseImageMeta(`kit${id}@atlas=dyes@palette8`, `kit${id}@atlas=dyes@palette8.png`);
		const buffer = encode({ width: 3, height: 2, channels: 1, depth: 2,
			palette: [[0, 0, 0, 0], [red, 0, 0, 255], [red, 0, 0, 255]],
			data: Uint8Array.of(0b01100000, 0b00100100) });
		inputs.push({ type: 'image', id, name: sanitizedName, ...meta, buffer: Buffer.from(buffer) });
	}
	const resources = await getResourcesList(inputs);
	await createTextureAtlases(resources);
	const assets = await generateRomAssets(resources, false);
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
	const rgba = encodePng(filledImage(1, 1));
	await assert.rejects(getResourcesList([{ ...source, buffer: rgba }]), /indexed PNG/);
	const mixed = await getResourcesList([source, { ...source, name: 'auto', palette8: false, buffer: rgba },
		{ type: 'atlas', id: 2, name: 'inks' }]);
	await assert.rejects(createTextureAtlases(mixed), /mixes @palette8/);
});

test('palette4 admission is selected only when the native GX palette is lossless', () => {
	const rgba = new Uint8Array(17 * 4);
	for (let color = 0; color < 17; color += 1) {
		const offset = color * 4;
		rgba[offset] = color << 3;
		rgba[offset + 3] = 0xff;
	}
	assert.equal(gxTextureFitsPalette4(rgba.subarray(0, 16 * 4)), true);
	assert.equal(gxTextureFitsPalette4(rgba), false);
});

test('a packed cart texture resolves through the ROM loader and inspector', async t => {
	const red = filledImage(16, 16, [[0, 0, 16, 16, 0xff0000]]), green = filledImage(16, 16, [[0, 0, 16, 16, 0x00ff00]]);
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
		img: red,
	};
	const second: ImageResource = {
		type: 'image',
		name: 'second',
		id: 3,
		collisionType: 'aabb',
		targetAtlasName: 'story',
		img: green,
	};
	const resources: Resource[] = [group, first, second];

	await createTextureAtlases(resources);
	assert.ok(group.gxTexture);
	assert.equal(group.gxTexture.mode, GX_GPU_TEXTURE_MODE_PALETTE4);
	assert.deepEqual([first.textureU, first.textureV], [0, 0]);
	assert.deepEqual([second.textureU, second.textureV], [16, 0]);

	const assets = await generateRomAssets(resources, false);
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

	const built = await buildCart(t, { 'first@atlas=story.png': encodePng(red), 'second@atlas=story.png': encodePng(green) });
	const rom = built.rom, loaded = await loadRomAssetList(rom, 'cart', built.index, built.resources);
	const loadedTexture = loaded.entries.find(asset => asset.type === 'texture')!;
	const loadedFirst = loaded.entries.find(asset => asset.resid === first.name)!;
	const loadedSecond = loaded.entries.find(asset => asset.resid === second.name)!;
	assert.equal(loadedTexture.resid, textureId);
	assert.deepEqual(loadedTexture.texturemeta, texture.texturemeta);
	assert.equal(loadedFirst.imgmeta!.gx_atlas_id, textureId);
	assert.equal(loadedSecond.imgmeta!.gx_atlas_id, textureId);
	assert.deepEqual(loadedFirst.imgmeta, assets[1].imgmeta);
	assert.deepEqual(loadedSecond.imgmeta, assets[2].imgmeta);

	const textures = new Map<string, Uint8Array>(), context = { rombin: rom, modalWidth: 80, modalHeight: 24, previewZoom: 1 };
	const firstView = assetPreview(loadedFirst, loaded.entries, textures, context);
	const secondView = assetPreview(loadedSecond, loaded.entries, textures, context);
	assert.deepEqual(Array.from(firstView.previewSections[0].rgba.subarray(0, 4)), [255, 0, 0, 255]);
	assert.deepEqual(Array.from(secondView.previewSections[0].rgba.subarray(0, 4)), [0, 255, 0, 255]);
	assert.ok(loadedFirst.collision_bin_start !== undefined);
	assert.equal(Object.hasOwn(loadedFirst.imgmeta, 'hitpolygons'), false);
	assert.ok(firstView.previewSections[1].rgba.some(channel => channel !== 0));
});

test('GX image pages address the second column in units of 64 VRAM words', () => {
	assert.equal(gxImagePage(GX_GPU_TEXTURE_MODE_PALETTE4, 256, 768), 0x811);
	assert.equal(gxImagePage(GX_GPU_TEXTURE_MODE_PALETTE8, 256, 768), 0x892);
	assert.equal(gxImagePage(GX_GPU_TEXTURE_MODE_DIRECT16, 256, 768), 0x914);
});
