import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { valueInteger } from '../../machine/ts/machine/cpu/values/value';
import { compileLuaSource, materializeCpuCompletionValues, runCompletionClosure } from '../helpers/cpu_test_harness';
import { runCompiledTestSystem } from '../helpers/blua32';

const source = readFileSync('tests/benchmarks/luajit_compare/fixtures/open_slot.lua', 'utf8');

test('branch and return limits keep an escaped open cell, including on the cold arm', () => {
	for (const opt of [0, 3] as const) {
		const compiled = compileLuaSource(source, 'open_slot.lua', opt);
		const cpu = runCompiledTestSystem(compiled, 100000);
		runCompletionClosure(cpu, materializeCpuCompletionValues(cpu)[0], []);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(21201)]);
	}
});

test('a CALL beyond word 16384 returns to the following instruction', () => {
	const source = 'local function f(n) return n + 1 end\nlocal t = {n = 0}\n'
		+ 't.n = f(t.n)\n'.repeat(4097) + 'return t.n';
	const cpu = runCompiledTestSystem(compileLuaSource(source, 'long_function.lua', 0), 1_000_000);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(4097)]);
});
