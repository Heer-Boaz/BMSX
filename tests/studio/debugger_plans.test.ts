import { asClosure } from '../../machine/ts/machine/cpu/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	RuntimeDebuggerPlanResult,
	RuntimeDebuggerPlanManager,
	type RuntimeDebuggerControlPlan,
	type RuntimeDebuggerCompletionResult,
} from '../../ide/runtime/debugger_plans';
import { compileCoroutineTest } from '../helpers/coroutine';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD } from '../helpers/blua32';
import { materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
function controlPlan(
	events: string[],
	name: string,
	result: RuntimeDebuggerPlanResult,
): RuntimeDebuggerControlPlan {
	return {
		honorUserStops: false,
		executionDomainMask: 2,
		preMaskableInterruptDomainMask: 2,
		shouldStop: (domain, pc) => domain === 0 && pc === 12,
		willExecute: () => events.push(`${name}:will`),
		didExecute: () => {
			events.push(`${name}:did`);
			return result;
		},
		didFault: () => {
			events.push(`${name}:fault`);
			return RuntimeDebuggerPlanResult.Complete;
		},
		discard: () => events.push(`${name}:discard`),
	};
}

function completionFixture() {
	const code = new Uint8Array(5 * INSTRUCTION_BYTES);

	writeAD(code, 0, Bc.CLOSURE, 0, 0);
	writeAD(code, 1, Bc.RET, 0, 2);
	writeABC(code, 2, Bc.NEWT, 0, 0, 0);
	writeAD(code, 3, Bc.RET, 0, 2);
	writeAD(code, 4, Bc.RFE, 0, 0);
	const image = linkRawTestSystemBlua32({
		text: code,
		functions: [
			{ firstWord: 0, wordCount: 2 },
			{ firstWord: 2, wordCount: 2, maxStack: 1 },
			{ firstWord: 4, wordCount: 1 },
		],
		closureRelocations: [{ wordIndex: 0, functionIndex: 1 }],
		startupFunctionIndex: 0,
		irqFunctionIndex: 2,
		exceptionFunctionIndex: 2,
	});
	const { cpu } = createTestSystemCpu(image);
	runGuestToHalt(cpu, 100);
	const closure = asClosure(materializeCpuCompletionValues(cpu)[0]);
	return { cpu, closure };
}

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
		cpu.run(1, thread);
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
