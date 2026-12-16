import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { describeBlua32InstructionAtPc, indexBlua32FunctionInstructions } from '../../toolchain/ts/rompack/disassembler';
import { linkRawTestSystemBlua32, writeAD } from '../helpers/blua32';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
test('function browsing includes only the instructions in the selected function', () => {
	const text = new Uint8Array(4 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.RET0, 0, 1);
	writeAD(text, 1, Bc.MOV, 1, 2);
	writeAD(text, 2, Bc.RET0, 0, 1);
	writeAD(text, 3, Bc.RET0, 0, 1);
	const { image } = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 1 }, { firstWord: 1, wordCount: 2, maxStack: 3 }, { firstWord: 3, wordCount: 1 },
	] });
	const fn = image.functions[1];
	const addresses = indexBlua32FunctionInstructions(image, 1);
	assert.deepEqual([...addresses], [fn.address, fn.address + INSTRUCTION_BYTES, fn.address + 2 * INSTRUCTION_BYTES]);
	assert.equal(describeBlua32InstructionAtPc(image, null, addresses[1]).bc, Bc.MOV);
	assert.equal(describeBlua32InstructionAtPc(image, null, addresses[2]).bc, Bc.RET0);
	assert.deepEqual([...indexBlua32FunctionInstructions(image, 2)], [image.functions[2].address, image.functions[2].address + INSTRUCTION_BYTES]);
});
