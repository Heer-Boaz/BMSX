import { logicalThreadBytes } from '../helpers/guest_kernel';
import assert from 'node:assert/strict';
import test from 'node:test';
import { RunResult } from '../../machine/ts/machine/cpu/run_result';
import { valueBool, valueInteger } from '../../machine/ts/machine/cpu/values/value';
import { valueToString } from '../../machine/ts/machine/cpu/values/value';
import { createTestSystemCpu } from '../helpers/blua32';
import { compileFrameEvaluationTest } from '../helpers/frame_evaluation';
import { materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';

for (const optLevel of [3] as const) test(`retained frame accesses O${optLevel} allocate nothing after compilation`, () => {
	const { cpu } = createTestSystemCpu(compileFrameEvaluationTest(`
local exercise = function(value, ...)
 local index<const> = frame_count(coroutine.running()) - 1
 local scope<const> = frame_bindings.open(index, {
  value = { index = 0, upvalue = false, available = true, is_const = false },
 }, index)
 advance = assert(load('for i = 1, 10000 do value = value + 1 end; return value', '=frame-loop', 't', nil, scope))
 halt_until_irq
 assert(value == 20000)
 scope.close()
 return true
end
return exercise(0)
`, optLevel));
	runGuestToHalt(cpu, 30_000_000);
	assert.equal(cpu.isHaltedUntilIrq(), true);
	const depth = cpu.getFrameDepth(), name = cpu.stringPool.find('advance')!;
	cpu.beginCompletionCall(cpu.getGlobalByKey(name));
	assert.equal(cpu.run(30_000_000), RunResult.Returned);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(10000)]);
	const heap = cpu.collectTrackedHeapBytes(), globals = cpu.globalSlotCount;
	const ram = cpu.memory.captureSaveState(), saved = cpu.captureRuntimeState();
	for (let iteration = 0; iteration < 2; iteration++) {
		cpu.memory.restoreSaveState(ram); cpu.restoreRuntimeState(saved);
		cpu.beginCompletionCall(cpu.getGlobalByKey(name));
		assert.equal(cpu.run(30_000_000), RunResult.Returned);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(20000)]);
		assert.equal(cpu.getFrameDepth(), depth);
		assert.equal(cpu.luaHeap.usedBytes(), heap, 'no transient guest allocation before explicit collection');
		const stackBytes = logicalThreadBytes(cpu, cpu.activeThread.address);
		const collected = cpu.collectTrackedHeapBytes();
		const releasedStackBytes = stackBytes - logicalThreadBytes(cpu, cpu.activeThread.address);
		assert.equal(collected, heap - releasedStackBytes,
			'collection only releases retired compiler stack capacity');
		assert.equal(cpu.globalSlotCount, globals);
		assert.equal(cpu.isHaltedUntilIrq(), false);
	}
	cpu.clearHaltUntilIrq();
	runGuestToHalt(cpu, 30_000_000);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueBool(true), valueBool(true)]);
});

for (const optLevel of [0, 3] as const) test(`physical O${optLevel}: nested monitor calls do not renumber the stopped stack without symbols`, () => {
	const image = compileFrameEvaluationTest(`
function probe(index)
 local ok, pc, result = repl.evaluate('setreg(0, reg(0)+1); return pc, reg(0)', '=monitor', 'frame', index)
 assert(ok and result == 43)
 return pc
end
local park = function(value, ...)
 halt_until_irq
 return value == 43
end
return park(42)
`, optLevel, false);
	const { cpu } = createTestSystemCpu(image);
	runGuestToHalt(cpu, 30_000_000);
	assert.equal(cpu.isHaltedUntilIrq(), true);
	const depth = cpu.getFrameDepth(), pc = cpu.readFramePc(depth - 1);
	cpu.beginCompletionCall(cpu.getGlobalByKey(cpu.stringPool.find('probe')!), [valueInteger(depth - 1)]);
	assert.equal(cpu.run(30_000_000), RunResult.Returned);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(pc)]);
	assert.equal(cpu.getFrameDepth(), depth);
	assert.equal(cpu.readFramePc(depth - 1), pc);
	cpu.clearHaltUntilIrq();
	runGuestToHalt(cpu, 30_000_000);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueBool(true), valueBool(true)]);
});
