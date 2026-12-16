import assert from 'node:assert/strict';
import { test } from 'node:test';
import { valueBool, valueFloat, valueInteger, valueNil } from '../../machine/ts/machine/cpu/values/value';
import { compileLuaSource, runCompiledLua } from '../helpers/cpu_test_harness';
import { disassembleTestBlua32Functions, linkTestSystemBlua32 } from '../helpers/blua32';

for (const optLevel of [0, 1, 2, 3] as const) test(`short-circuit exits preserve values and effects at O${optLevel}`, () => {
	for (const [a, b, c, selected, effects, falseValue, falseEffects] of [
		[1, 2, 3, 37, 1, valueNil(), 6],
		[3, 2, 1, 41, 2, valueBool(false), 5],
		[1, 3, 2, 41, 2, valueNil(), 6],
	] as const) {
		const source = `
local effects = 0
local function hit(digit, value) effects = effects * 10 + digit; return value end
local function conditions(a, b, c)
	local selected = (a < b and b < c) and hit(1, 37) or hit(2, 41)
	local first_effects = effects
	effects = 0
	local value = (hit(1, false) and hit(2, 9)) or (hit(3, 0) and hit(4, 53))
	local second_effects = effects
	effects = 0
	local false_value = (a < b or hit(5, false)) and hit(6, nil)
	local third_effects = effects
	effects = 0
	local floating = (hit(7, 37) or hit(8, 41)) and 1.5
	return selected, first_effects, value, second_effects, false_value, third_effects,
		floating, effects, not (a < b and b < c), (a < b and b < c) or 0
end
return conditions(${a}, ${b}, ${c})
`;
		const condition = a < b && b < c;
		assert.deepEqual(runCompiledLua(source, 'short-circuit.lua', optLevel), [
			valueInteger(selected), valueInteger(effects), valueInteger(53), valueInteger(134), falseValue,
			valueInteger(falseEffects), valueFloat(1.5), valueInteger(7), valueBool(!condition),
			condition ? valueBool(true) : valueInteger(0),
		]);
	}
});

for (const optLevel of [0, 3] as const) test(`all comparisons preserve authored operand order at O${optLevel}`, () => {
	for (const operator of ['==', '~=', '<', '<=', '>', '>=']) {
		const source = `
local effects = 0
local function hit(digit, value) effects = effects * 10 + digit; return value end
local a = hit(1, 3) ${operator} hit(2, 2)
local b = (hit(3, 3) ${operator} hit(4, 2)) and 7 or 9
if hit(5, 3) ${operator} hit(6, 2) then effects = effects * 10 + 7 end
return a, b, effects
`;
		const truthy = operator === '~=' || operator === '>' || operator === '>=';
		assert.deepEqual(runCompiledLua(source, 'comparison-order.lua', optLevel), [
			valueBool(truthy), valueInteger(truthy ? 7 : 9), valueInteger(truthy ? 1234567 : 123456),
		]);
	}
});

test('nested comparison conditions do not materialize intermediate Boolean values', () => {
	const source = `local function select(a, b, c) return (a < b and b < c) and 37 or 41 end
return select(1, 2, 3)`;
	const compiled = compileLuaSource(source, 'short-circuit-code.lua', 0);
	const image = linkTestSystemBlua32(compiled);
	const index = image.symbols.metadata.functionIds.findIndex(id => id.endsWith('local:select'));
	const disassembly = disassembleTestBlua32Functions(image, [image.symbols.functionAddresses[index]]);
	assert.doesNotMatch(disassembly, /\bKPRI\b/);
});
