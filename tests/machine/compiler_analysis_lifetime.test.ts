import assert from 'node:assert/strict';
import { test } from 'node:test';
import { valueInteger } from '../../machine/ts/machine/cpu/value';
import { compileLuaSource, materializeCpuCompletionValues, runCompiledLua } from '../helpers/cpu_test_harness';
import { runCompiledTestSystem } from '../helpers/blua32';

test('incremental SSA restores reaching values before visiting sibling paths', () => {
	const source = `
local function choose(p, input)
	local a, b = input, input + 1
	if p then
		a = a + 3
		if input < 10 then b = a + 4 else b = a + 5 end
	else
		b = a + 7
		a = b + 8
	end
	return a, b
end
local a, b = choose(true, 4)
local c, d = choose(false, 4)
local e, f = choose(true, 14)
return a, b, c, d, e, f
`;
	for (const optLevel of [0, 3] as const) assert.deepEqual(runCompiledLua(source, 'ssa-siblings.lua', optLevel),
		[7, 11, 19, 11, 17, 22].map(valueInteger));
});

test('releasing source-flow snapshots retains nested closure write facts', () => {
	const source = `
local current = 1
local function increment() current = current + 1 end
local function observe()
	local first = current + 10
	increment()
	local second = current + 10
	return first, second
end
local a, b = observe()
local c, d = observe()
return a, b, c, d, current
`;
	for (const optLevel of [0, 3] as const) assert.deepEqual(runCompiledLua(source, 'closure-flow-lifetime.lua', optLevel),
		[11, 12, 12, 13, 3].map(valueInteger));
});

test('a long sequence of CFG joins compiles with iterative dominator traversal', () => {
	const branches = Array.from({ length: 512 }, () => 'if input then value = value + 1 else value = value + 2 end');
	const source = `local function count(input) local value = 0\n${branches.join('\n')}\nreturn value end\nreturn count(false)`;
	const compiled = compileLuaSource(source, 'ssa-long-dominator-tree.lua', 3);
	const cpu = runCompiledTestSystem(compiled, 1_000_000);
	assert.equal(cpu.readLuaFaultReasonWord(), 0);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(1024)]);
});
