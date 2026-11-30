import { StringPool } from '../../machine/ts/machine/cpu/string_pool';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ValueTag, valueFromTag, valueInteger, valuePayload, valueTag } from '../../machine/ts/machine/cpu/value';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';

const CASES = [
	{ source: '0', storage: 'word', text: '0' },
	{ source: '0.0', storage: 'f32', text: '0.0' },
	{ source: '-0.0', storage: 'f32', text: '-0.0' },
	{ source: '1.23456789', storage: 'f32', text: '1.234568' },
	{ source: '1234566.5', storage: 'f32', text: '1234566.0' },
	{ source: '1234567.5', storage: 'f32', text: '1234568.0' },
	{ source: '9999999.5', storage: 'f32', text: '1e+07' },
	{ source: '1000000', storage: 'word', text: '1000000' },
	{ source: '1000000.0', storage: 'f32', text: '1000000.0' },
	{ source: '0x80000000', storage: 'word', text: '-2147483648' },
	{ source: '-2147483648', storage: 'f32', text: '-2.147484e+09' },
	{ source: '0.0001', storage: 'f32', text: '0.0001' },
	{ source: '0.00001', storage: 'f32', text: '1e-05' },
	{ source: '1e-45', storage: 'f32', text: '1.401298e-45' },
	{ source: '3.4028234663852886e38', storage: 'f32', text: '3.402823e+38' },
	{ source: '1 / 0', storage: 'f32', text: 'inf' },
	{ source: '-1 / 0', storage: 'f32', text: '-inf' },
	{ source: '0 / 0', storage: 'f32', text: 'nan' },
] as const;

function runNumericProgram(source: string, results: readonly string[], path: string, optLevel: 3) {
	const names = results.map((_, index) => `result${index}`);
	const linked = linkManagedTestSystem(`
bss observed: u32[${results.length * 2}]
local observed_words<const>: *u32 = observed
${source}
local ${names.join(', ')} = ${results.join(', ')}
${names.map((name, index) => `observed_words[${2 * index}] = blua32.payload(${name})
observed_words[${2 * index + 1}] = blua32.tag(${name})`).join('\n')}
`, optLevel, [], [], path);
	const { cpu, memory } = bootManagedTestSystem(linked, path);
	const symbol = linked.object.sections.bss.symbols.find(symbol => symbol.name === `module:${path}/bss:observed`)!;
	const address = linked.layout.header.bssAddress + symbol.offset;
	runGuestToHalt(cpu, 4_194_304);
	const values = names.map((_, index) => valueFromTag(memory.readMappedWord(address + 8 * index + 4),
		memory.readMappedWord(address + 8 * index) >>> 0));
	return { memory, values };
}

function runStringResults(source: string, results: readonly string[], path: string, optLevel: 3) {
	const { memory, values } = runNumericProgram(source, results, path, optLevel);
	assert.ok(values.every(value => valueTag(value) === ValueTag.String));
	const strings = new StringPool(memory);
	return { values, strings: values.map(value => strings.bytes(valuePayload(value))) };
}

for (const optLevel of [3] as const) {
	test(`O${optLevel} folded numeric concatenation matches runtime Number text`, () => {
		for (const sample of CASES) {
			const source = `
rodata operand: ${sample.storage} = ${sample.source}
local forward<const> = 'v=' .. (${sample.source})
local backward<const> = (${sample.source}) .. '=v'
local numbers<const> = (${sample.source}) .. 42
local chain<const> = '[' .. (${sample.source}) .. ']'
`;
			const { values, strings } = runStringResults(source, [
				'forward', "'v=' .. *operand", 'backward', "*operand .. '=v'",
				'numbers', '*operand .. 42', 'chain', "'[' .. *operand .. ']'",
			], 'numeric_concat.lua', optLevel);
			assert.deepEqual(strings, [
				`v=${sample.text}`, `v=${sample.text}`,
				`${sample.text}=v`, `${sample.text}=v`,
				`${sample.text}42`, `${sample.text}42`,
				`[${sample.text}]`, `[${sample.text}]`,
			], sample.source);
			for (let index = 0; index < values.length; index += 2)
				assert.equal(values[index], values[index + 1], 'runtime concatenation interns to the same String as the constant');
		}
	});

	test(`O${optLevel} rodata string initializers use Number text conversion`, () => {
		const source = `
rodata labels: string[${CASES.length}] = {
${CASES.map(sample => `    '[' .. (${sample.source}) .. ']',`).join('\n')}
}
`;
		const results = CASES.map((_, index) => `labels[${index}]`);
		assert.deepEqual(runStringResults(source, results, 'numeric_concat_rodata.lua', optLevel).strings,
			CASES.map(sample => `[${sample.text}]`));
	});

	test(`O${optLevel} static dimensions measure folded numeric text`, () => {
		const source = CASES.map((sample, index) => `
local label${index}<const> = '[' .. (${sample.source}) .. ']'
bss via_constant${index}: u8[#label${index}]
bss direct${index}: u8[#('[' .. (${sample.source}) .. ']')]
`).join('\n');
		const results = CASES.flatMap((_, index) => [`#via_constant${index}`, `#direct${index}`]);
		assert.deepEqual(runNumericProgram(source, results, 'numeric_concat_dimensions.lua', optLevel).values,
			CASES.flatMap(sample => [valueInteger(sample.text.length + 2), valueInteger(sample.text.length + 2)]));
	});
}
