import { valueTag, ValueTag } from '../../machine/ts/spec/blua32/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { numberToF32Bits } from '../../machine/ts/common/float32';
import { scanNumeral } from '../../machine/ts/machine/cpu/numeral';
import { asStringId, valueFloatBits, valueInteger, valuesEqual } from '../../machine/ts/machine/cpu/value';
import { runCompiledTestSystem } from '../helpers/blua32';
import { compileLuaSource, materializeCpuCompletionValues } from '../helpers/cpu_test_harness';

const integers = [['0', 0], ['1000000', 1000000], ['0x80000000', -2147483648]] as const;
const floats = [
	['0.0', 0], ['-0.0', -0], ['1.23456789', 1.23456789], ['1234566.5', 1234566.5],
	['1234567.5', 1234567.5], ['9999999.5', 9999999.5], ['1000000.0', 1000000],
	['-2147483648', -2147483648], ['0.0001', 0.0001], ['0.00001', 0.00001],
	['1e-45', 2 ** -149], ['3.4028234663852886e38', (2 - 2 ** -23) * 2 ** 127],
] as const;
const cases = [
	...integers.map(([source, n]) => ({source, storage: 'word', expected: valueInteger(n)})),
	...floats.map(([source, n]) => ({source, storage: 'f32', expected: valueFloatBits(numberToF32Bits(n))})),
	// Nonfinite display isn't a Lua numeral; folding must still preserve its string identity.
	...['1 / 0', '-1 / 0', '0 / 0'].map(source => ({source, storage: 'f32', expected: null})),
];

for (const opt of [0, 3] as const) test(`O${opt} folded, stored and live numeric text have the same Lua value and byte length`, () => {
	for (const {source, storage, expected} of cases) {
		const program = `
rodata operand: ${storage} = ${source}
rodata label: string = '[' .. (${source}) .. ']'
local label_text<const> = '[' .. (${source}) .. ']'
bss via_local: u8[#label_text]
bss direct: u8[#('[' .. (${source}) .. ']')]
return '' .. *operand, '[' .. *operand .. ']', *label, label_text,
    (${source}) .. '=v', *operand .. '=v', (${source}) .. 42, *operand .. 42,
    #via_local, #direct
`;
		const cpu = runCompiledTestSystem(compileLuaSource(program, 'numeric_concat.lua', opt), 100000);
		const values = materializeCpuCompletionValues(cpu);
		const strings = values.slice(0, 8).map(v => {
			assert.equal(valueTag(v), ValueTag.String);
			return cpu.stringPool.bytes(asStringId(v));
		});
		const text = strings[0], label = `[${text}]`;
		if (expected !== null) assert.ok(valuesEqual(scanNumeral(text), expected), source);
		assert.deepEqual(strings.slice(1), [label, label, label, text + '=v', text + '=v', text + '42', text + '42'], source);
		assert.deepEqual(values.slice(8), [valueInteger(label.length), valueInteger(label.length)], source);
	}
});
