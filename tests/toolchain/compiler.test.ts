import test from 'node:test';
import assert from 'node:assert/strict';
import { outcome, sameOnNativeMachine } from '../helpers/machine_program';
import { CORPUS } from './corpus';

// Contract 8: a valid program gives the same result at every optimisation level. Every
// program of the corpus runs at O0 and O3 on the TypeScript and the C++ machine, and
// gives the outcome the corpus states.

for (const [topic, programs] of CORPUS) test(topic, async t => {
	for (const [name, source, expected, modules] of programs) await t.test(name, () =>
		assert.deepEqual(outcome(name, source, modules), expected));
});

sameOnNativeMachine();
