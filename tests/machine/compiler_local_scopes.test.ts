import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compileLuaSource } from '../helpers/cpu_test_harness';

test('repeat body local debug scopes include the until condition but not the following statement', () => {
	const source = 'local passes = 0\nrepeat\n passes += 1\n local ready = passes >= 3\nuntil ready\nreturn passes';
	for (const optLevel of [3] as const) {
		const compiled = compileLuaSource(source, 'entry', optLevel);
		const local = compiled.metadata.localSlotsByProto[compiled.entryProtoIndex].find(slot => slot.name === 'ready')!;
		assert.deepEqual(local.scope.end, { line: 5, column: 11 });
	}
});
