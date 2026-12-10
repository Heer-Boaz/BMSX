import assert from 'node:assert/strict';
import { test } from 'node:test';

import { writeLE32 } from '../../machine/ts/common/endian';
import { Bc } from '../../machine/ts/spec/blua32/bytecode';
import { BLUA32_FUNCTION_CODE_ADDRESS_OFFSET } from '../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';

function linkFunctions() {
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.KSMI, 0, 1);
	writeAD(text, 1, Bc.RET, 0, 2);
	writeAD(text, 3, Bc.KSMI, 0, 2);
	writeAD(text, 4, Bc.RET, 0, 2);
	return linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 2, maxStack: 2 }, { firstWord: 3, wordCount: 2 },
	] });
}

test('ROM publication rejects a branch or skip leaving its function, a HALT tail, and overlapping functions', () => {
	const image = linkFunctions();
	const pc = image.image.header.textAddress / INSTRUCTION_BYTES;
	const [, sibling] = image.symbols.functionAddresses;
	const cases: [string, (rom: Uint8Array) => void][] = [
		['branch to sibling', rom => writeAJ(rom, pc + 1, Bc.JMP, 0, 1)],
		['skip over last instruction', rom => writeABC(rom, pc, Bc.EQVV, 0, 0, 1)],
		['HALT can resume', rom => writeAD(rom, pc + 1, Bc.HALT, 0, 0)],
		['partial overlap', rom => writeLE32(rom, sibling + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, image.image.header.textAddress + INSTRUCTION_BYTES)],
	];
	for (const [label, change] of cases) {
		const romBytes = image.romBytes.slice();
		change(romBytes);
		assert.throws(() => createTestSystemCpu({ romBytes }), undefined, label);
	}
});
