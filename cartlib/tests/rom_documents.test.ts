import assert from 'node:assert/strict';
import test from 'node:test';
import { cartOutcome } from '../../tests/helpers/machine_program';
import type { RomAsset } from '../tools/assets';
import { buildRomAssetSymbolModule } from '../tools/asset_symbols';
import { parseRomDocument } from '../tools/rom_data';

/** Data documents that refer to each other and to packed assets, as the build lays them out. */
const ROM_ASSETS: RomAsset[] = [
	{ type: 'data', resid: 'first', document: parseRomDocument('first.cards.yaml',
		'code: 11\ntext: "audio:bell"\nitem: { $asset: "data:other#item" }\nvalues: [0, false, "café"]') },
	{ type: 'data', resid: 'other', document: parseRomDocument('other.cards.json',
		'{"code":22,"item":{"spans":[{"$asset":"data:letters"},{"$asset":"data:letters"}]}}') },
	{ type: 'data', resid: 'letters', document: parseRomDocument('letters.json', '{"text":"abc"}') },
];

const SOURCE = `
local assets<const> = require('data')
local first = assets.data_first
local cards = assets.groups.cards
return first.text, first.item == assets.data_other.item, first.item.spans[1] == first.item.spans[2],
	#first.values, first.values[2], first.values[3], (pcall(function() first.item.spans[1] = nil end)), #cards,
	cards[1].code ~= cards[2].code and cards[1].code + cards[2].code`;

for (const [order, entries] of [['as listed', ROM_ASSETS], ['reversed', [...ROM_ASSETS].reverse()]] as const) {
	test(`ROM data reaches the cart by kind and id, whatever the source order (${order})`, () => {
		assert.deepEqual(cartOutcome(`documents ${order}`, SOURCE, { data: buildRomAssetSymbolModule(entries) }),
			{ values: ['audio:bell', true, true, 3, false, 'café', false, 2, 33] });
	});
}
