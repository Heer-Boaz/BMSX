import test from 'node:test';
import assert from 'node:assert/strict';
import { writeLE32 } from '../../machine/ts/common/endian';
import {
	BLUA32_GLOBAL_LINKED, BLUA32_GLOBAL_NAME_FLAGS_OFFSET, BLUA32_GLOBAL_NAME_VALUE_TAG_OFFSET,
	BLUA32_IMAGE_MAGIC_OFFSET, BLUA32_IMAGE_TEXT_ADDRESS_OFFSET, BLUA32_STRING_NEXT_OFFSET, BLUA32_STRING_RECORD_ALIGNMENT,
	BLUA32_TABLE_TEMPLATE_HEADER_SIZE,
} from '../../machine/ts/spec/blua32/image_format';
import { HASH_NODE_LINK } from '../../machine/ts/spec/blua32/table_format';
import { ValueTag } from '../../machine/ts/spec/blua32/value';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import type { TestBlua32ImagePair } from '../helpers/blua32';
import { imageOutcome, sameOnNativeMachine } from '../helpers/machine_program';

// Contract 6, the cart image: reset validates the cart once, before any code runs. A valid
// image leaves the cartridge fault registers at zero; a malformed one stays unpublished, and
// the registers name the failed check and the record it failed on. A case is a system
// program, linked with a small cart, that reads the registers; the case changes one word of
// the cart image first. Every case runs at O0 and O3 on the TypeScript and on the C++ machine.

const PROGRAM = `local fault<const>: *word = 0x08010424
local fault_address<const>: *word = 0x08010428
return *fault, *fault_address`;

const CART = "answer = 1 return answer, { ['cart text'] = 1 }, 'cart text'";

/** Where the change goes, in the cart's guest space, the word it writes, and the fault and address the registers then hold. */
type Change = (images: TestBlua32ImagePair) => { at: number; word: number; fault: number; address: number };

const imageAddress = (images: TestBlua32ImagePair) => images.cartSymbols.imageAddress;
const firstGlobal = (images: TestBlua32ImagePair) => images.cartImage.header.globalNameTableAddress;

const cases: readonly (readonly [name: string, change: Change | null])[] = [
	['a valid image', null],
	['a wrong magic word is an IMAGE_HEADER fault at the header', images =>
		({ at: imageAddress(images) + BLUA32_IMAGE_MAGIC_OFFSET, word: 0, fault: 1, address: imageAddress(images) })],
	['a String chain that leads outside the directory is a STRING_DIRECTORY fault at the link target', images => {
		const record = [...images.cartImage.strings].find(([, value]) => value === 'cart text')![0];
		const target = record + BLUA32_STRING_RECORD_ALIGNMENT;
		return { at: record + BLUA32_STRING_NEXT_OFFSET, word: target, fault: 2, address: target };
	}],
	['a global name with LINKED but not CONST is a GLOBAL_NAME fault at its record', images =>
		({ at: firstGlobal(images) + BLUA32_GLOBAL_NAME_FLAGS_OFFSET, word: BLUA32_GLOBAL_LINKED, fault: 3, address: firstGlobal(images) })],
	['text that is not aligned is a TEXT fault at the text address', images => {
		const text = images.cartImage.header.textAddress + 2;
		return { at: imageAddress(images) + BLUA32_IMAGE_TEXT_ADDRESS_OFFSET, word: text, fault: 4, address: text };
	}],
	['an unlinked global name with a value is a CONSTANT fault at its record', images =>
		({ at: firstGlobal(images) + BLUA32_GLOBAL_NAME_VALUE_TAG_OFFSET, word: ValueTag.Integer, fault: 5, address: firstGlobal(images) })],
	['a template hash node whose link leaves the node array is a TEMPLATE fault at the template', images => {
		const template = images.cartImage.header.tableTemplateAddress;
		return { at: template + BLUA32_TABLE_TEMPLATE_HEADER_SIZE + HASH_NODE_LINK, word: 0, fault: 6, address: template };
	}],
];

test('reset validates the cart image', async t => {
	for (const [name, change] of cases) await t.test(name, () => {
		let expected = [0, 0];
		const result = imageOutcome(name, PROGRAM, CART, (rom, images) => {
			if (change === null) return;
			const { at, word, fault, address } = change(images);
			writeLE32(rom, at - CART_ROM_BASE, word);
			expected = [fault, address | 0];
		});
		assert.deepEqual(result, { values: expected });
	});
});

sameOnNativeMachine();
