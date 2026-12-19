import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BoundingBoxExtractor } from '../tools/boundingbox_extractor';
import { filledImage } from './helpers/rgba_image';

function assertIntegerPolygons(polys: number[][]): void {
	for (const poly of polys) {
		for (const value of poly) {
			assert.equal(Number.isInteger(value), true);
		}
	}
}

test('extractDetailedConvexPieces keeps opaque blocks on integer coordinates', () => {
	const pieces = BoundingBoxExtractor.extractDetailedConvexPieces(filledImage(2, 2, [[0, 0, 2, 2, 0xffffff]]));
	assert.equal(pieces.length, 1);
	assert.deepEqual(pieces[0], [0, 0, 1, 0, 1, 1, 0, 1]);
});

test('concave sample extraction respects its explicit piece budget and integer-coordinate contract', () => {
	const image = filledImage(24, 24, [[1, 1, 4, 20, 0xffffff], [1, 17, 20, 4, 0xffffff], [17, 1, 4, 20, 0xffffff]]);
	const polys = BoundingBoxExtractor.extractDetailedConvexPieces(image, { maxPiecesPerComponent: 4 });
	assert.ok(polys.length > 1 && polys.length <= 4);
	assertIntegerPolygons(polys);
});
