import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { INSTRUCTION_BYTES, ValueMoveKind } from '../../machine/ts/spec/blua32/instruction_format';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';

test('BIOS word arithmetic, exact mixed comparisons, and binary32 exponentiation', () => {
	const source = `
local arithmetic<const> = require('number/arithmetic')
local math<const> = require('math')
local compare<const> = require('number/compare_mixed')
local power<const> = require('number/power').power
bss observed: u32[72]
local words<const>: *u32 = observed
words[0] = arithmetic.add(blua32.payload(0x7fffffff), blua32.tag(0x7fffffff), blua32.payload(1), blua32.tag(1))
words[1] = arithmetic.sub(blua32.payload(16777217), blua32.tag(16777217), blua32.payload(16777216.0), blua32.tag(16777216.0))
words[2] = arithmetic.mul(blua32.payload(-0.0), blua32.tag(-0.0), blua32.payload(2), blua32.tag(2))
words[3] = arithmetic.add(blua32.payload(2.5), blua32.tag(2.5), blua32.payload(3), blua32.tag(3))
words[4] = compare(16777217, 0x4b800000)
words[5] = compare(-16777217, 0xcb800000)
words[6] = compare(0x7fffffff, 0x4f000000)
words[7] = compare(0x80000000, 0xcf000000)
words[8] = compare(0, 0x80000000)
words[9] = compare(1, 0x7fc00000)
words[10] = compare(1, 0x3f800001)
local base = 2
local exponent = 10
words[11] = blua32.payload(base ^ exponent)
base = -2
base ^= 3
words[12] = blua32.payload(base)
words[13] = power(blua32.payload(2), blua32.tag(2), blua32.payload(-149), blua32.tag(-149))
words[14] = power(blua32.payload(2), blua32.tag(2), blua32.payload(-150), blua32.tag(-150))
words[15] = power(blua32.payload(-0.0), blua32.tag(-0.0), blua32.payload(-3), blua32.tag(-3))
words[16] = power(blua32.payload(-2), blua32.tag(-2), blua32.payload(0.5), blua32.tag(0.5))
words[17] = power(blua32.payload(1), blua32.tag(1), blua32.payload(blua32.float_from_bits(0x7fc00000)), blua32.tag(blua32.float_from_bits(0x7fc00000)))
words[18] = power(blua32.payload(1.5), blua32.tag(1.5), blua32.payload(3.25), blua32.tag(3.25))
words[19] = blua32.tag(false)
words[20] = blua32.tag('')
words[21] = blua32.payload(true)
words[22] = blua32.payload(blua32.float_from_bits(0xffc01234))
words[23] = arithmetic.div(blua32.payload(1), blua32.tag(1), blua32.payload(0), blua32.tag(0))
words[24] = arithmetic.floor_divide(blua32.payload(-5.5), blua32.tag(-5.5), blua32.payload(2), blua32.tag(2))
words[25] = arithmetic.mod(blua32.payload(-5.5), blua32.tag(-5.5), blua32.payload(2), blua32.tag(2))
words[26] = arithmetic.mod(blua32.payload(blua32.float_from_bits(5)), blua32.tag(blua32.float_from_bits(5)), blua32.payload(blua32.float_from_bits(2)), blua32.tag(blua32.float_from_bits(2)))
words[27] = arithmetic.mod(blua32.payload(-0.0), blua32.tag(-0.0), blua32.payload(3.0), blua32.tag(3.0))
local denominator<const> = blua32.float_from_bits(words[27])
local numerator<const> = blua32.float_from_bits(words[18] - words[18] + 0x3f800000)
words[28] = blua32.payload(numerator / denominator)
local float_cell<const>: *f32 = observed + 88
words[29] = blua32.payload(*float_cell)
words[30] = blua32.payload(blua32.float_from_bits(words[22]))
local float_output<const>: *f32 = observed + 124
*float_output = blua32.float_from_bits(words[22])
float_output[1] = words[4]
words[33] = arithmetic.floor_divide(blua32.payload(-0.0), blua32.tag(-0.0), blua32.payload(2.0), blua32.tag(2.0))
words[34] = arithmetic.floor_divide(blua32.payload(-8388607.5), blua32.tag(-8388607.5), blua32.payload(1.0), blua32.tag(1.0))
words[35] = arithmetic.floor_divide(blua32.payload(-0.5), blua32.tag(-0.5), blua32.payload(1.0), blua32.tag(1.0))
words[36] = arithmetic.floor_divide(blua32.payload(6.0), blua32.tag(6.0), blua32.payload(3.0), blua32.tag(3.0))
words[37] = math.floor(-8388607.5)
words[38] = math.ceil(8388607.5)
words[39] = blua32.float_bits(math.fmod(-0.0, 3.0))
words[40] = math.fmod(-5, 3)
words[41] = math.fmod(5, -3)
words[42] = blua32.float_bits(math.fmod(-5.5, 2))
words[43] = blua32.float_bits(math.fmod(5, -2.5))
words[44] = math.abs(0x80000000)
words[45] = blua32.float_bits(math.abs(-0.0))
words[46] = blua32.float_bits(math.abs(blua32.float_from_bits(0xffc01234)))
local integral<const>, fraction<const> = math.modf(-3.75)
words[47] = integral
words[48] = blua32.float_bits(fraction)
local raw_product<const>: *f32 = observed + 196
*raw_product = numerator * denominator
local negative<const> = words[22]
local positive<const> = words[4]
words[50] = negative < positive and 1 or 0
words[51] = negative <= positive and 1 or 0
words[52] = negative == positive and 1 or 0
local projected_float<const> = numerator + denominator
local projected_bits<const> = blua32.payload(projected_float)
words[53] = projected_bits
local boxed_bits = false
boxed_bits = blua32.payload(numerator - denominator)
words[54] = boxed_bits + words[53]
local signed_words<const>: *i32 = observed
words[55] = blua32.float_bits(signed_words[0] + 0.0)
words[56] = blua32.float_bits(0.0 + signed_words[4])
local dynamic<const> = { -7, -0.0 }
float_output[26] = dynamic[1]
float_output[27] = dynamic[2]
words[59] = -signed_words[0]
words[60] = blua32.float_bits(-numerator)
words[61] = blua32.float_bits(-dynamic[2])
local quotient = signed_words[4]
quotient /= 2
words[62] = blua32.float_bits(quotient)
local divisors<const> = { 2, 2.0 }
words[63] = blua32.float_bits(dynamic[1] / divisors[1])
words[64] = blua32.float_bits(dynamic[1] / divisors[2])
words[65] = blua32.float_bits(dynamic[2] / divisors[1])
words[66] = blua32.float_bits(dynamic[2] / divisors[2])
local divisor = signed_words[4] + 2
local residue = signed_words[0]
residue %= divisor
words[67] = residue
words[68] = signed_words[0] // divisor
words[69] = signed_words[0] % divisor
words[70] = blua32.iadd(1.0, 1)
local floating_divisor<const> = blua32.float_from_bits(words[18] - words[18] + 0x40200000)
local mixed_remainder<const> = divisor % floating_divisor
words[71] = blua32.float_bits(mixed_remainder + 1)
`;
	const path = 'number-arithmetic-probe';
	const image = linkManagedTestSystem(source, 3, ['math', 'math/trig', 'math/trig/reduce']
		.map(path => ({ path, source: readFileSync('machine/bios/' + path + '.lua', 'utf8') })), [], path);
	const entries = image.biosImports.functions.filter(entry => entry.softwareLinkSymbol?.startsWith('arith_'));
	assert.deepEqual(entries.map(entry => entry.softwareLinkSymbol),
		['arith_add', 'arith_sub', 'arith_mul', 'arith_div', 'arith_floor_divide', 'arith_mod', 'arith_neg']);
	assert.ok(entries.every(entry => entry.codeAddress !== undefined));
	assert.deepEqual(entries.map(entry => entry.softwareResults), [2, 2, 2, 1, 2, 2, 2]);
	assert.equal(new Set(entries.map(entry => entry.codeAddress)).size, entries.length);
	const ordered = image.biosImports.functions.find(entry => entry.softwareLinkSymbol === 'order_values')!;
	const orderBody = image.layout.functions.find(fn => fn.codeAddress === ordered.codeAddress)!;
	let integerOrder = false, floatOrder = false;
	for (let pc = orderBody.codeAddress; pc < orderBody.codeAddress + orderBody.codeByteCount;) {
		const row = decodeBlua32InstructionAtPc(image.layout.textBytes, image.layout.header.textAddress, pc);
		assert.ok(row.op !== OpCode.RESERVED_24 && row.op !== OpCode.RESERVED_25, 'the guest ordering service does not use tagged numeric ordering');
		integerOrder ||= row.op === OpCode.ILT || row.op === OpCode.ILE;
		floatOrder ||= row.op === OpCode.FLT || row.op === OpCode.FLE;
		pc = row.pc + INSTRUCTION_BYTES;
	}
	assert.ok(integerOrder && floatOrder);
	const power = image.biosImports.functions.find(entry => entry.softwareLinkSymbol === 'power_values')!;
	const powerBody = image.layout.functions.find(fn => fn.codeAddress === power.codeAddress)!;
	const powerOps = new Set<OpCode>();
	for (let pc = powerBody.codeAddress; pc < powerBody.codeAddress + powerBody.codeByteCount;) {
		const row = decodeBlua32InstructionAtPc(image.layout.textBytes, image.layout.header.textAddress, pc);
		assert.ok(row.op !== OpCode.MOV || row.c !== ValueMoveKind.FloatFromBits,
			'the exponentiation entry does not materialize a tagged Float');
		powerOps.add(row.op);
		pc = row.pc + INSTRUCTION_BYTES;
	}
	for (const op of [OpCode.FADD, OpCode.FSUB, OpCode.FMUL, OpCode.FDIV, OpCode.FLT, OpCode.ITOF])
		assert.ok(powerOps.has(op));
	const entry = image.layout.functions[image.symbols.metadata.functionIds.indexOf(`module:${path}/entry`)];
	const lines = source.split('\n');
	const floatingOperations = new Set([
		'words[28] = blua32.payload(numerator / denominator)', 'quotient /= 2',
		'words[63] = blua32.float_bits(dynamic[1] / divisors[1])',
		'words[64] = blua32.float_bits(dynamic[1] / divisors[2])',
		'words[65] = blua32.float_bits(dynamic[2] / divisors[1])',
		'words[66] = blua32.float_bits(dynamic[2] / divisors[2])',
	].map(line => lines.indexOf(line) + 2));
	const integerOperations = new Map(([
		['residue %= divisor', OpCode.MOD],
		['words[68] = signed_words[0] // divisor', OpCode.FLOORDIV],
		['words[69] = signed_words[0] % divisor', OpCode.MOD],
	] as const).map(([line, op]) => [lines.indexOf(line) + 2, op] as const));
	const proven = new Set<number>();
	const provenFloat = new Set<number>();
	for (let pc = entry.codeAddress; pc < entry.codeAddress + entry.codeByteCount;) {
		const row = decodeBlua32InstructionAtPc(image.layout.textBytes, image.layout.header.textAddress, pc);
		const range = image.symbols.metadata.debugRanges[(row.pc - image.layout.header.textAddress) / INSTRUCTION_BYTES];
		if (range && floatingOperations.has(range.start.line) && row.op === OpCode.FDIV) provenFloat.add(range.start.line);
		if (range && integerOperations.has(range.start.line)) {
			assert.notEqual(row.op, OpCode.JAL, 'a proven integer source expression does not call the BIOS');
			if (row.op === integerOperations.get(range.start.line)) proven.add(range.start.line);
		}
		assert.ok(row.op !== OpCode.RESERVED_24 && row.op !== OpCode.RESERVED_25, 'AOT order comparisons do not use tagged predicates');
		if (row.op === OpCode.LOAD_MEM || row.op === OpCode.LOAD_MEM_D || row.op === OpCode.STORE_MEM || row.op === OpCode.STORE_MEM_D)
			assert.notEqual(row.c, MemoryAccessKind.ReservedBinary32, 'typed F32 uses the word bus access');
		pc = row.pc + INSTRUCTION_BYTES;
	}
	// Helpers can contribute additional inlined divisions. Each authored
	// division still has to reach the native binary32 datapath itself.
	assert.deepEqual(provenFloat, floatingOperations);
	assert.equal(proven.size, integerOperations.size);
	const { cpu, memory } = bootManagedTestSystem(image, path);
	const symbol = image.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	const address = image.layout.header.bssAddress + symbol.offset;
	runGuestToHalt(cpu, 500_000);
	assert.deepEqual(Array.from({ length: 18 }, (_, i) => memory.readMappedWord(address + 4 * i) >>> 0),
		[0x80000000, 0, 0x80000000, 0x40b00000, 1, 0xffffffff, 0xffffffff, 0, 0, 2, 0xffffffff,
			0x44800000, 0xc1000000, 1, 0, 0xff800000, 0x7fc00000, 0x3f800000]);
	assert.equal(memory.readMappedWord(address + 196) >>> 0, 0x80000000);
	assert.deepEqual([200, 204, 208, 212, 216, 220, 224].map(offset => memory.readMappedWord(address + offset) >>> 0), [1, 1, 0, 0x3f800000, 0x7f000000, 0xcf000000, 0x3f800000]);
	assert.equal(memory.readMappedWord(address + 228) >>> 0, 0xc0e00000);
	assert.equal(memory.readMappedWord(address + 232) >>> 0, 0x80000000);
	assert.deepEqual([236, 240, 244].map(offset => memory.readMappedWord(address + offset) >>> 0),
		[0x80000000, 0xbf800000, 0]);
	assert.deepEqual(Array.from({ length: 5 }, (_, i) => memory.readMappedWord(address + (62 + i) * 4) >>> 0),
		[0x3f000000, 0xc0600000, 0xc0600000, 0x80000000, 0x80000000]);
	assert.deepEqual(Array.from({ length: 3 }, (_, i) => memory.readMappedWord(address + (67 + i) * 4) >>> 0),
		[1, 0xd5555555, 1]);
	assert.deepEqual([280, 284].map(offset => memory.readMappedWord(address + offset) >>> 0),
		[0x3f800001, 0x3fc00000]);
	const expected = new Float32Array([1.5 ** 3.25]);
	assert.ok(Math.abs((memory.readMappedWord(address + 72) >>> 0) - new Uint32Array(expected.buffer)[0]) <= 1);
	assert.deepEqual([76, 80, 84, 88, 92, 96, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144, 148, 152, 156, 160, 164, 168, 172, 176, 180, 184, 188, 192].map(offset => memory.readMappedWord(address + offset) >>> 0),
		[1, 5, 0, 0xffc01234, 0x7f800000, 0xc0400000, 0x3f000000, 1, 0x80000000, 0xff800000, 0xffc01234, 0xffc01234, 0xffc01234, 0x3f800000, 0x80000000, 0xcb000000, 0xbf800000, 0x40000000, 0xff800000, 0x00800000, 0x80000000, 0xfffffffe, 2, 0xbfc00000, 0, 0x80000000, 0, 0x7fc01234, 0xfffffffd, 0xbf400000]);
});
