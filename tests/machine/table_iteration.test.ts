import { valuePayload } from '../../machine/ts/spec/blua32/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asClosure, valueBool } from '../../machine/ts/machine/cpu/value';
import { createTestSystemCpu } from '../helpers/blua32';
import { profileWarmGuestKernel } from '../helpers/guest_kernel';
import { compileTableIterationTest, tableIterationVectors } from '../helpers/table_iteration';
import { materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';

test('steady-state table deletion and reinsertion do not reserve guest heap', t => {
	const { cpu } = createTestSystemCpu(compileTableIterationTest(tableIterationVectors.delete_reinsert_churn, 3));
	cpu.installBootPrimitives();
	runGuestToHalt(cpu, 1_000_000);
	const kernel = asClosure(cpu.getGlobalByKey(cpu.stringPool.find('churn_kernel')!));
	const table = valuePayload(cpu.getGlobalByKey(cpu.stringPool.find('churn_values')!));
	assert.equal(cpu.gc.tables.storedSlotCount(table), 32);
	const profile = profileWarmGuestKernel(cpu, kernel, 128);
	assert.equal(profile.reservations, 0);
	assert.equal(profile.reservedBytes, 0);
	assert.equal(profile.retainedAfter, profile.retainedBefore);
	t.diagnostic(JSON.stringify(profile));
});

test('next traverses all mappings when the guest deletes the current key', () => {
	const { cpu } = createTestSystemCpu(compileTableIterationTest(tableIterationVectors.mixed_current_deletion, 3));
	cpu.installBootPrimitives();
	runGuestToHalt(cpu, 1_000_000);
});

for (const contract of ['pairs_contract', 'for_close'] as const)
for (const opt of [0, 3] as const) test(`${contract} (O${opt})`, () => {
	const rom = compileTableIterationTest(tableIterationVectors[contract], opt);
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu(rom, backend);
		cpu.installBootPrimitives();
		runGuestToHalt(cpu, 1_000_000);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueBool(true)]);
	}
});
