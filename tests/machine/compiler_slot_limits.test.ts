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
		runCompletionClosure(cpu, asClosure(materializeCpuCompletionValues(cpu)[0]), []);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(21201)]);
	}
});

// A frame link names a resume position inside a function in 14 bits; the compiler owns the limit
// so that no call needs a far form.
test('a function longer than a frame link can address does not compile', () => {
	const lines = ['local t = {}'];
	for (let i = 0; i < 9000; ++i) lines.push(`t.a${i & 7} = t.b${i & 7}`);
	assert.throws(() => compileLuaSource(lines.join('\n'), 'long_function.lua', 0), /function too long/);
	assert.doesNotThrow(() => compileLuaSource(lines.slice(0, 4000).join('\n'), 'long_function.lua', 0));
});
