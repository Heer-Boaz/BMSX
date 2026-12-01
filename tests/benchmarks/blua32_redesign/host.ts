import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cpus, release } from 'node:os';
import { CPU, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { stockHeapManagementOffset, STOCK_ARENA_OCCUPIED_OFFSET } from '../../../toolchain/ts/firmware/stock_heap_layout';

export const environment = () => ({node:process.version,platform:process.platform,arch:process.arch,
  kernel:release(),cpu:cpus()[0].model,memoryMax:readFileSync('/sys/fs/cgroup/memory.max','utf8').trim(),
  optLevel:3,debug:true,cpuBackend:'typescript-interpreter'});

/** Use one fresh process per trial: no observer, checkpoint or warm-up run. */
export function unobserved(cpu: CPU) {
  const start = performance.now();
  let outcome = RunResult.Yielded, totalCycles = 0, grants = 0;
  for (; outcome === RunResult.Yielded && grants < 2000; ++grants) {
    outcome = cpu.run(1_000_000);
    totalCycles += 1_000_000 - cpu.instructionBudgetRemaining;
  }
  const hostUnobservedMs = performance.now() - start;
  assert.equal(outcome, RunResult.Halted);
  assert.equal(cpu.captureRuntimeState().hardHalted, false);
  assert.equal(cpu.captureRuntimeState().exceptionActive, false);
  const management = stockHeapManagementOffset(cpu.memory);
  return {mode:'unobserved-fresh-process',grantCycles:1_000_000,maximumGrants:2000,grants,totalCycles,hostUnobservedMs,
    finalHeap:{logicalBytes:cpu.memory.readRamRecordWord(management+0x3f0),
      physicalBytes:cpu.memory.readRamRecordWord(management+STOCK_ARENA_OCCUPIED_OFFSET)}};
}
