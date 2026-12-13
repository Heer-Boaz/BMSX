import { valueFromTag } from '../../machine/ts/spec/blua32/value';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { RunResult } from '../../machine/ts/machine/cpu/run_result';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { captureRuntimeSaveState } from '../../machine/ts/machine/runtime/save_state';
import { encodeRuntimeSaveState } from '../../machine/ts/machine/runtime/save_state/codec';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { DYNAMIC_RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';

assert.equal(process.argv.length, 7, 'Expected ROM, state-output, grant, word-count and warmup-passes');
const [romPath, statePath, grantText, wordsText, warmupText] = process.argv.slice(2);
const grant = Number(grantText), wordCount = Number(wordsText), warmupPasses = Number(warmupText);
const runtime = new Runtime({ systemRomBytes: readFileSync(romPath), cartridge: null, machineModel: PSX_MACHINE_SPEC }, {
	sampleInputControllerSnapshot: () => {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect: () => {},
});
runtime.boot();
const cpu = runtime.machine.cpu;
// The reset frame's own function: later passes call it again.
const closure = valueFromTag(cpu.rootThread.currentFrame!.functionTag, cpu.rootThread.currentFrame!.functionWord);
let result = RunResult.Yielded, cycles = 0, milliseconds = 0, firstPassMilliseconds = 0, slices = 0, maxDeadlineOverrunCycles = 0;
for (let pass = 0; pass <= warmupPasses; ++pass) {
	// Re-enter through the ordinary call owner; never restore guest state or
	// clear executable caches between passes. V8 tiering may still continue.
	if (pass !== 0) cpu.beginCompletionCall(closure);
	for (let index = 0; index < wordCount; ++index) cpu.rootThread.currentFrame!.registers.setInteger(8 + index, 0x20000000 | (index & 65535));
	result = RunResult.Yielded; cycles = slices = maxDeadlineOverrunCycles = 0;
	const start = performance.now();
	while (result === RunResult.Yielded) {
		result = cpu.run(grant);
		cycles += grant - cpu.instructionBudgetRemaining;
		++slices;
		maxDeadlineOverrunCycles = Math.max(maxDeadlineOverrunCycles, -cpu.instructionBudgetRemaining);
	}
	milliseconds = performance.now() - start;
	if (pass === 0) firstPassMilliseconds = milliseconds;
	assert.equal(result, RunResult.Halted);
	assert.equal(cpu.getFrameDepth(), 0); assert.equal(cpu.readCauseWord(), 0); assert.equal(cpu.isHaltedUntilIrq(), false);
}
if (wordCount > 0) {
	assert.equal(runtime.machine.memory.readMappedWord(DYNAMIC_RAM_BASE), 0x20000000);
	assert.equal(runtime.machine.memory.readMappedWord(DYNAMIC_RAM_BASE + (wordCount - 1) * 4), 0x20000000 | ((wordCount - 1) & 65535));
}
const state = captureRuntimeSaveState(runtime);
assert.equal(state.cpuState.hardHalted, false); assert.equal(state.cpuState.memoryWriteBlocked, false);
writeFileSync(statePath, encodeRuntimeSaveState(state));
console.log(JSON.stringify({ backend: 'ts-interpreter', activeCycles: cycles, idleCycles: 0, milliseconds, megahertz: cycles / milliseconds / 1000,
	warmupPasses, firstPassMilliseconds, slices, maxDeadlineOverrunCycles,
	remainingCycles: cpu.instructionBudgetRemaining, currentPc: cpu.readCurrentInstructionPc(), lastPc: cpu.lastPc }));
