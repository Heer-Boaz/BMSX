import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeLE32 } from '../../machine/ts/common/endian';
import { Machine } from '../../machine/ts/machine/machine';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { CART_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import {
	BLUA32_CONSTANT_PAYLOAD_OFFSET,
	BLUA32_CONSTANT_RECORD_SIZE,
	BLUA32_CONSTANT_TAG_OFFSET,
	BLUA32_STRING_NEXT_OFFSET,
	BLUA32_STRING_RECORD_ALIGNMENT,
	BLUA32_TABLE_TEMPLATE_HEADER_SIZE,
} from '../../machine/ts/spec/blua32/image_format';
import { HASH_NODE_LINK } from '../../machine/ts/spec/blua32/table_format';
import { ValueTag } from '../../machine/ts/spec/blua32/value';
import {
	CARTRIDGE_FAULT_CONSTANT,
	CARTRIDGE_FAULT_NONE,
	CARTRIDGE_FAULT_STRING_DIRECTORY,
	CARTRIDGE_FAULT_TEMPLATE,
} from '../../machine/ts/spec/bmsx/cartridge';
import { IO_CART_FAULT, IO_CART_FAULT_ADDRESS } from '../../machine/ts/spec/bmsx/io';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { linkTestBlua32Pair } from '../helpers/blua32';
import { cartridgeCard } from '../helpers/cartridge';
import { compileLuaSource, parseLuaChunk } from '../helpers/cpu_test_harness';

const NO_INPUT = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };

// Reset validates the inserted cart once: a malformed image is not published,
// and the cartridge registers name the failed check and the failing record.
test('reset reports a malformed cart image in the cartridge registers and does not publish it', () => {
	const cartSource = "return { ['cart text'] = 1 }, 'cart text'";
	const cart = compileLuaChunkToProgram(parseLuaChunk(cartSource, 'cart.lua'), [],
		{ entrySource: cartSource, optLevel: 3, programDomain: 'cart' });
	const pair = linkTestBlua32Pair(compileLuaSource('return 0'), cart);
	const { header } = pair.cartImage;
	const constant = header.constantTableAddress + BLUA32_CONSTANT_RECORD_SIZE * pair.cartImage.constants.indexOf('cart text');
	const record = [...pair.cartImage.strings].find(([, value]) => value === 'cart text')![0];
	const templates = header.tableTemplateAddress;
	const offset = (address: number) => address - CART_ROM_BASE;
	const corruptions = [
		{ name: 'nothing', at: 0, word: 0, fault: CARTRIDGE_FAULT_NONE, address: 0 },
		{ name: 'a constant tag', at: offset(constant) + BLUA32_CONSTANT_TAG_OFFSET, word: ValueTag.Table,
			fault: CARTRIDGE_FAULT_CONSTANT, address: constant },
		{ name: 'a String payload', at: offset(constant) + BLUA32_CONSTANT_PAYLOAD_OFFSET, word: record + BLUA32_STRING_RECORD_ALIGNMENT,
			fault: CARTRIDGE_FAULT_CONSTANT, address: constant },
		{ name: 'a template link', at: offset(templates) + BLUA32_TABLE_TEMPLATE_HEADER_SIZE + HASH_NODE_LINK, word: 0,
			fault: CARTRIDGE_FAULT_TEMPLATE, address: templates },
		{ name: 'a directory chain', at: offset(record) + BLUA32_STRING_NEXT_OFFSET, word: record + BLUA32_STRING_RECORD_ALIGNMENT,
			fault: CARTRIDGE_FAULT_STRING_DIRECTORY, address: record + BLUA32_STRING_RECORD_ALIGNMENT },
	];
	for (const corruption of corruptions) {
		const rom = pair.cartRomBytes.slice();
		if (corruption.fault !== CARTRIDGE_FAULT_NONE) writeLE32(rom, corruption.at, corruption.word);
		const memory = new Memory({ systemRom: pair.systemRomBytes, cartridge: cartridgeCard(rom) }, PSX_MACHINE_SPEC.ramBytes);
		const machine = new Machine(memory, NO_INPUT, PSX_MACHINE_SPEC);
		machine.cpu.reset();
		assert.equal(machine.cpu.isExecutionDomainResident(CART_EXECUTION_DOMAIN_ID), corruption.fault === CARTRIDGE_FAULT_NONE,
			`a cart with ${corruption.name} corrupted is published exactly when it is valid`);
		assert.equal(memory.readMappedU32LE(IO_CART_FAULT), corruption.fault, corruption.name);
		assert.equal(memory.readMappedU32LE(IO_CART_FAULT_ADDRESS), corruption.address, corruption.name);
	}
});
