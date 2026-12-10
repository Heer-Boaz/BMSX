import { asClosure } from '../../machine/ts/machine/cpu/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	RuntimeDebuggerPlanManager,
	type RuntimeDebuggerCompletionResult,
} from '../../ide/runtime/debugger_plans';
import { compileCoroutineTest } from '../helpers/coroutine';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { createTestSystemCpu } from '../helpers/blua32';
import { runGuestToHalt } from '../helpers/cpu_test_harness';

test('completion follows the actual root thread across guest coroutine switches', () => {
	const { cpu } = createTestSystemCpu(compileCoroutineTest(`
function probe()
 local co = coroutine.create(function() local n = 0; for i=1,20 do n = n + i end; return n end)
 local ok, value = coroutine.resume(co)
 assert(ok and value == 210)
end
halt_until_irq`, 0));
	cpu.installBootPrimitives();
	runGuestToHalt(cpu, 100000);
	const thread = cpu.activeThread.address, depth = cpu.getFrameDepth();
	cpu.beginCompletionCall(asClosure(cpu.getGlobalByKey(cpu.stringPool.intern('probe'))));
	const plans = new RuntimeDebuggerPlanManager(cpu);
	const events: RuntimeDebuggerCompletionResult[] = [];
	plans.pushCompletionBatch(thread, depth, [SYSTEM_EXECUTION_DOMAIN_ID], result => events.push(result));
	let switched = false;
	for (let grant = 0; grant < 10000 && cpu.readThreadFrameDepth(thread) > depth; grant++) {
		cpu.run(1);
		plans.pruneCompletedCompletionBatches();
		if (cpu.activeThread.address !== thread) {
			switched = true;
			assert.deepEqual(events, [], 'a child coroutine is not the init completion root');
			assert.equal(plans.completionBatchAtFrame(cpu.activeThread.address, depth), null);
			assert.ok(plans.completionBatchAtFrame(thread, depth));
		}
	}
	assert.equal(switched, true, 'test actually executed the retained child thread');
	assert.equal(cpu.readThreadFrameDepth(thread), depth);
	assert.deepEqual(events, [{ status: 'completed' }]);
});
