import assert from 'node:assert/strict';
import test from 'node:test';
import { INSTRUCTION_BYTES, ValueMoveKind } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';

test('BIOS namespace growth preserves the raw payload and tag words', () => {
	const path = 'namespace-word-probe';
	const image = linkManagedTestSystem(`
local globals<const> = require('kernel/global_bank')
bss small: pair[5]
bss large: pair[10]
bss namespace: namespace_bank
bss observed: u32[9]
local bank<const>: *namespace_bank = namespace
local names<const>: *u32 = small
bank.count = 0
globals.internal.grow(namespace, small, 2)
bank.count = 2
names[0] = 101
names[1] = 102
globals.write_slot(0, namespace, 0, 0, 2)
globals.write_slot(0, namespace, 1, 0x87654321, 3)
globals.internal.grow(namespace, large, 4)
local cells<const>: *value_pair_words = bank.values
local result<const>: *u32 = observed
result[0] = cells[0].payload
result[1] = cells[0].tag
result[2] = cells[1].payload
result[3] = cells[1].tag
local first_payload<const>, first_tag<const> = globals.read_name(namespace, 101)
local second_payload<const>, second_tag<const> = globals.read_name(namespace, 102)
result[4] = first_payload == 0 and first_tag == 2 and 1 or 0
result[5] = second_payload == 0x87654321 and second_tag == 3 and 1 or 0
local payload<const> = cells[1].payload
result[6] = blua32.tag(payload)
result[7] = blua32.payload(payload)
local nonzero<const> = payload ~= 0
result[8] = blua32.payload(nonzero)
`, 3, [], [], path);
	const startup = image.symbols.metadata.functionIds.indexOf(`module:${path}/entry`);
	let loads = 0, stores = 0;
	for (let pc = image.layout.header.textAddress; pc < image.layout.header.textAddress + image.layout.header.textByteCount;) {
		const decoded = decodeBlua32InstructionAtPc(image.layout.textBytes, image.layout.header.textAddress, pc);
		loads += +(decoded.op === OpCode.LOAD_PAIR);
		stores += +(decoded.op === OpCode.STORE_PAIR);
		pc = decoded.pc + INSTRUCTION_BYTES;
	}
	assert.ok(loads > 0);
	assert.equal(loads, stores);
	const { codeAddress, codeByteCount } = image.layout.functions[startup];
	for (let pc = codeAddress; pc < codeAddress + codeByteCount;) {
		const decoded = decodeBlua32InstructionAtPc(image.layout.textBytes, image.layout.header.textAddress, pc);
		assert.ok(decoded.op !== OpCode.MOV || (decoded.c !== ValueMoveKind.Tag && decoded.c !== ValueMoveKind.Payload),
			'proven types do not need hardware tag or payload extraction');
		pc = decoded.pc + INSTRUCTION_BYTES;
	}
	const { cpu, memory } = bootManagedTestSystem(image, path);
	const symbol = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	const address = image.layout.header.bssAddress + symbol.offset;
	runGuestToHalt(cpu, 500_000);
	assert.deepEqual([0, 4, 8, 12, 16, 20, 24, 28, 32].map(offset => memory.readMappedWord(address + offset)), [0, 2, 0x87654321, 3, 1, 1, 3, 0x87654321, 0]);
});

test('a loaded zero word is truthy without a tagged branch', () => {
	const path = 'word-truth-probe';
	const image = linkManagedTestSystem(`
bss observed: u32
local output<const>: *u32 = observed
local word<const> = *output
if word then *output = 17 else *output = 29 end
`, 3, [], [], path);
	const entry = image.symbols.metadata.functionIds.indexOf(`module:${path}/entry`);
	const { codeAddress, codeByteCount } = image.layout.functions[entry];
	for (let pc = codeAddress; pc < codeAddress + codeByteCount;) {
		const row = decodeBlua32InstructionAtPc(image.layout.textBytes, image.layout.header.textAddress, pc);
		assert.ok(row.op !== OpCode.RESERVED_29 && row.op !== OpCode.RESERVED_2A);
		pc = row.pc + INSTRUCTION_BYTES;
	}
	const { cpu, memory } = bootManagedTestSystem(image, path);
	runGuestToHalt(cpu, 500_000);
	const symbol = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	assert.equal(memory.readMappedWord(image.layout.header.bssAddress + symbol.offset), 17);
});

test('proven reference equality compares addresses and disjoint types need no tag check', () => {
	const path = 'word-reference-equality-probe';
	const image = linkManagedTestSystem(`
bss observed: u32[3]
local output<const>: *u32 = observed
local a<const>, b<const> = {}, {}
output[0] = a == b and 1 or 0
output[1] = a == a and 1 or 0
output[2] = a == output[0] and 1 or 0
`, 3, [], [], path);
	const entry = image.symbols.metadata.functionIds.indexOf(`module:${path}/entry`);
	const { codeAddress, codeByteCount } = image.layout.functions[entry];
	let wordComparisons = 0;
	for (let pc = codeAddress; pc < codeAddress + codeByteCount;) {
		const row = decodeBlua32InstructionAtPc(image.layout.textBytes, image.layout.header.textAddress, pc);
		assert.notEqual(row.op, OpCode.RESERVED_23);
		wordComparisons += +(row.op === OpCode.IEQ);
		pc = row.pc + INSTRUCTION_BYTES;
	}
	assert.ok(wordComparisons > 0);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	runGuestToHalt(cpu, 500_000);
	const symbol = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	const address = image.layout.header.bssAddress + symbol.offset;
	assert.deepEqual([0, 4, 8].map(offset => memory.readMappedWord(address + offset)), [0, 1, 0]);
});
