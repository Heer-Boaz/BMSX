import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateRomAssets } from '../tools/convert';
import type { ImageResource } from '../tools/resource_types';
import { decodeCollisionShapeVariant } from '../tools/collision_shape_codec';
import { loadRomAssetList } from '../tools/loader';
import { buildCart } from './helpers/cart_build';
import { encodePng, filledImage } from './helpers/rgba_image';

for (const collisionType of ['aabb', 'convex', 'concave'] as const) {
	test(`image ${collisionType} variants reflect the same pixel-center geometry and bounds`, async () => {
		const source: ImageResource = {
			type: 'image', name: 'asymmetric', id: 1, collisionType,
			targetAtlasName: 'fixture', textureU: 0, textureV: 0,
			img: filledImage(14, 11, [[1, 1, 3, 3, 0xffffff], [8, 4, 3, 3, 0xffffff]]),
		};
		const [asset] = await generateRomAssets([source], false);
		const metadata = asset.imgmeta!;
		assert.deepEqual(Object.keys(metadata).sort(), ['gx_atlas_id', 'height', 'texture_u', 'texture_v', 'width'],
			'image metadata must not duplicate the ROM collision geometry');
		const original = decodeCollisionShapeVariant(asset.collision_bin_buffer!, 'original');
		assert.equal(original.pieces?.length, collisionType === 'aabb' ? undefined : collisionType === 'convex' ? 1 : 2);
		for (const [name, expected] of [
			['original', [1, 1, 10, 6]], ['fliph', [3, 1, 12, 6]],
			['flipv', [1, 4, 10, 9]], ['fliphv', [3, 4, 12, 9]],
		] as const) {
			const decoded = decodeCollisionShapeVariant(asset.collision_bin_buffer!, name);
			assert.deepEqual(decoded.bounds, { left: expected[0], top: expected[1], right: expected[2], bottom: expected[3] });
			if (collisionType !== 'aabb') {
				const polygons = original.pieces!;
				assert.equal(decoded.pieces!.length, polygons.length);
				for (let index = 0; index < polygons.length; index++) {
					const piece = decoded.pieces![index];
					const polygon = polygons[index];
					assert(piece.kind === 'convex_poly');
					assert(polygon.kind === 'convex_poly');
					assert.deepEqual(piece.vertices, polygon.vertices.map((coordinate, axis) => axis % 2 === 0
						? name === 'fliph' || name === 'fliphv' ? 13 - coordinate : coordinate
						: name === 'flipv' || name === 'fliphv' ? 10 - coordinate : coordinate));
				}
			}
		}
	});
}

test('an @atlas=none image reaches the ROM as its collision shape alone', async t => {
	const { rom, index, resources } = await buildCart(t, {
		'fist@atlas=none@cx.png': encodePng(filledImage(14, 11, [[1, 1, 3, 3, 0xffffff]])),
	});
	const { entries } = await loadRomAssetList(rom, 'cart', index, resources);
	const [fist, ...others] = entries.filter(entry => ['image', 'texture', 'collision_shape'].includes(entry.type));
	assert.deepEqual(others, []);
	assert.equal(fist.type, 'collision_shape');
	assert.equal(fist.resid, 'fist');
	const shape = decodeCollisionShapeVariant(rom.subarray(fist.start, fist.end), 'fliph');
	assert.deepEqual(shape.bounds, { left: 10, top: 1, right: 12, bottom: 3 });
	assert.equal(shape.pieces!.length, 1);
});

test('a @pivot=bottom image and its cut-out hit area share the middle of the bottom edge', async t => {
	const { rom, index, resources } = await buildCart(t, {
		'body@atlas=sprites@pivot=bottom.png': encodePng(filledImage(15, 11, [[1, 1, 3, 3, 0xffffff]])),
		'spark@atlas=sprites@pivot=center.png': encodePng(filledImage(15, 11, [[1, 1, 3, 3, 0xffffff]])),
		'fist@atlas=none@cx@pivot=bottom.png': encodePng(filledImage(15, 11, [[1, 1, 3, 3, 0xffffff]])),
	});
	const { entries } = await loadRomAssetList(rom, 'cart', index, resources);
	assert.deepEqual(entries.find(entry => entry.resid === 'body')!.imgmeta!.pivot, { x: 7, y: 11 });
	assert.deepEqual(entries.find(entry => entry.resid === 'spark')!.imgmeta!.pivot, { x: 7, y: 5 });
	const fist = entries.find(entry => entry.resid === 'fist')!;
	const bytes = rom.subarray(fist.start, fist.end);
	const original = decodeCollisionShapeVariant(bytes, 'original');
	assert.deepEqual(original.bounds, { left: -6, top: -10, right: -4, bottom: -8 });
	// The box stays in place: only the pixels inside it turn around.
	const mirrored = decodeCollisionShapeVariant(bytes, 'fliph');
	assert.deepEqual(mirrored.bounds, { left: 4, top: -10, right: 6, bottom: -8 });
	const piece = mirrored.pieces![0];
	assert(piece.kind === 'convex_poly');
	assert.deepEqual([Math.min(...piece.vertices.filter((_, axis) => axis % 2 === 0)), Math.max(...piece.vertices.filter((_, axis) => axis % 2 === 1))], [4, -8]);
});
