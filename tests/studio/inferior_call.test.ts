import assert from 'node:assert/strict';
import test from 'node:test';
import { createCartlibProgramHarness } from '../helpers/cartlib_cpu';
import { runCpuWithinBudget, runGuestToHalt } from '../helpers/cpu_execution';
import { StockStringIndex } from '../../toolchain/ts/firmware/stock_string_index';
import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import { inferiorCallSlots, inspectInferiorEntry, StudioInferiorCalls } from '../../ide/runtime/inferior_call';
import { valueInteger, valueNil } from '../../machine/ts/machine/cpu/value';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { ALL_EXECUTION_DOMAINS_MASK as ALL } from '../../machine/ts/spec/blua32/execution_domain';
test('debugger evaluation executes guest load and preserves the halted caller and open result tuple', () => {
	const { cpu } = createCartlibProgramHarness(`
local kept = 37
debug_evaluate = function(...)
	local reader = assert(load('return function(x,...) return x+5,... end'))()
	return reader(kept, ...)
end
halt_until_irq`, { optLevel: 3 });
	runGuestToHalt(cpu, 10_000_000);
	const thread = cpu.activeThread, depth = thread.frameDepth, pc = thread.currentFrame!.pc;
	const callable = readStockGlobalValue(cpu.memory, new StockStringIndex(cpu.memory).find('debug_evaluate')!);
	const entry = inspectInferiorEntry(cpu, callable), calls = new StudioInferiorCalls(cpu);
	const args = [valueInteger(7), valueNil(), valueInteger(9), valueNil()];
	const end = thread.stackTop + inferiorCallSlots(entry.maxStack, args.length);
	if (!thread.frameSpaceFits(end)) {
		cpu.requestRegisterWindow(end, depth + 2);
		cpu.setExecutionHook(() => cpu.activeThread.address === thread.address, ALL, ALL);
		runCpuWithinBudget(cpu, 10_000_000);
	}
	calls.begin(entry, callable, args);
	cpu.setExecutionHook(() => calls.atReturn(), ALL, ALL);
	assert.equal(runCpuWithinBudget(cpu, 10_000_000), RunResult.ExecutionStopped);
	calls.retire();
	assert.deepEqual(calls.values, [valueInteger(42), ...args]);
	assert.equal(thread.frameDepth, depth);
	assert.equal(thread.currentFrame!.pc, pc);
	assert.ok(cpu.isHaltedUntilIrq());
});
