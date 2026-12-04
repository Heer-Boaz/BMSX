import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asClosure, valuePayload } from '../../machine/ts/machine/cpu/value';
import { createTestSystemCpu } from '../helpers/blua32';
import { profileWarmGuestKernel } from '../helpers/guest_kernel';
import { compileTableIterationTest, tableIterationVectors } from '../helpers/table_iteration';
import { runGuestToHalt } from '../helpers/cpu_test_harness';

test('steady-state table deletion and reinsertion do not reserve guest heap', t => {
	const { cpu } = createTestSystemCpu(compileTableIterationTest(tableIterationVectors.delete_reinsert_churn, 3));
	cpu.installBootPrimitives();
	runGuestToHalt(cpu, 1_000_000);
	const kernel = asClosure(cpu.getGlobalByKey(cpu.stringPool.find('churn_kernel')!), cpu.gc);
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
