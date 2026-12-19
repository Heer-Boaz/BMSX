import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, cartOutcome, outcome, refusals, sameOnNativeMachine } from '../helpers/machine_program';
import { CORPUS, REFUSED } from '../../toolchain/corpus';

// Contract 8: a valid program gives the same result at every optimisation level. Every
// program of the corpus runs at O0 and O3 on the TypeScript and the C++ machine, and
// gives the outcome the corpus states.

for (const [topic, programs] of CORPUS) test(topic, async t => {
	for (const [name, source, expected, modules, build] of programs) await t.test(name, () =>
		assert.deepEqual(build === 'cart' ? cartOutcome(name, source, modules) : outcome(name, source, modules, undefined, build), expected));
});

// Contract 9: an invalid program is refused with every diagnostic the compiler reaches,
// each with its code and the range of the syntax that causes it, at every level.

for (const [topic, programs] of REFUSED) test(`refused: ${topic}`, async t => {
	for (const [name, source, expected, modules, externs] of programs) await t.test(name, () => {
		for (const level of LEVELS) assert.deepEqual(refusals(source, level, modules, externs).map(({ code, range: { path, start, end } }) =>
			[code, path, start.line, start.column, end.line, end.column]), expected, `O${level}`);
	});
});

sameOnNativeMachine();
