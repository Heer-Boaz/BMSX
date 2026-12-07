import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { asClosure, valueInteger } from '../../machine/ts/machine/cpu/value';
import { compileLuaSource, materializeCpuCompletionValues, runCompletionClosure } from '../helpers/cpu_test_harness';
import { runCompiledTestSystem } from '../helpers/blua32';

const source = readFileSync('tests/benchmarks/luajit_compare/fixtures/open_slot.lua', 'utf8');

test('branch and return limits keep an escaped open cell, including on the cold arm', () => {
	for (const opt of [0, 3] as const) {
		const compiled = compileLuaSource(source, 'open_slot.lua', opt);
		const cpu = runCompiledTestSystem(compiled, 100000);
		runCompletionClosure(cpu, asClosure(materializeCpuCompletionValues(cpu)[0], cpu.gc), []);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(21201)]);
	}
});
