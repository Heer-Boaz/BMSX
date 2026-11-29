import assert from 'node:assert/strict';
import test from 'node:test';
import { compileCartlibProgram, createCartlibProgramHarness } from '../helpers/cartlib_cpu';
import { runCpuWithinBudget, runGuestToHalt } from '../helpers/cpu_execution';
import { StockStringIndex } from '../../toolchain/ts/firmware/stock_string_index';
import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import { inferiorCallSlots, inspectInferiorEntry, StudioInferiorCalls } from '../../ide/runtime/inferior_call';
import { valueInteger, valueNil } from '../../machine/ts/machine/cpu/value';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { ALL_EXECUTION_DOMAINS_MASK as ALL } from '../../machine/ts/spec/blua32/execution_domain';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { cartridgeSlots } from '../helpers/cartridge';
import { createLoadedTestRuntimeSourceState, createTestRomToolingLayer } from '../helpers/runtime_sources';
import { createRuntimeDebuggerState, didExecuteRuntimeDebuggerPlan } from '../../ide/runtime/debugger_state';
import { createRuntimeFaultState } from '../../ide/runtime/fault_state';
import { admitHotResume, type HotResumeEvent } from '../../ide/runtime/hot_resume';
import { SuspendedGuestSession } from '../../ide/runtime/suspended_guest';
import { RuntimeTaskQueue } from '../../hosts/common/runtime_task_queue';
import type { Input } from '../../hosts/common/input/manager';
import type { HostAudioOutput } from '../../hosts/common/audio_output';
import type { VideoPresenter } from '../../machine/ts/render/video_presenter';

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


test('Hot Resume reruns the cart initializer and returns to the parked game', async () => {
	const { images, cart } = compileCartlibProgram(`
bss invocations: word
local function initialize<init>() *invocations = *invocations + 1 end
while true do halt_until_irq end
`, { optLevel: 3 });
	const { cartRomBytes, systemRomBytes } = images;
	const input = { sampleInputControllerSnapshot() {}, applyInputControllerVibrationEffect() {}, supervisorRequestLineHigh: () => false } as Input;
	const runtime = new Runtime({ systemRomBytes, cartridgeSlots: cartridgeSlots(cartRomBytes), machineModel: PSX_MACHINE_SPEC }, input);
	const sources = createLoadedTestRuntimeSourceState(createTestRomToolingLayer('system', 'system', systemRomBytes),
		[createTestRomToolingLayer('cart', 'cart', cartRomBytes), null]);
	const state = createRuntimeDebuggerState(runtime, sources);
	const tasks = new RuntimeTaskQueue({ muteRuntimeTask() {} } as HostAudioOutput,
		{ backend: { finishGxGpuReadbacks: async () => {} } } as VideoPresenter);
	runtime.boot();
	const { cpu, memory } = runtime.machine;
	runGuestToHalt(cpu, 10_000_000);
	const address = images.cartImage.header.bssAddress + cart.bss.symbols.find(s => s.name.endsWith('/bss:invocations'))!.offset;
	assert.equal(memory.readRamRecordWord(address), 0);
	const depth = cpu.getFrameDepth(), pc = cpu.readFramePc(depth - 1);
	const events: HotResumeEvent[] = [];
	admitHotResume(sources, new SuspendedGuestSession(runtime), createRuntimeFaultState(), state, input, tasks, runtime,
		null, () => true, event => events.push(event));
	for (let i = 0; i < 100 && !events.some(e => e.kind === 'completed'); ++i) {
		runCpuWithinBudget(cpu, 300000);
		if (state.plans.controlActive) didExecuteRuntimeDebuggerPlan(state);
		await tasks.join();
	}
	assert.ok(events.some(e => e.kind === 'completed'), JSON.stringify(events));
	assert.equal(memory.readRamRecordWord(address), 1);
	assert.equal(cpu.getFrameDepth(), depth);
	assert.equal(cpu.readFramePc(depth - 1), pc);
	assert.ok(cpu.isHaltedUntilIrq());
});
