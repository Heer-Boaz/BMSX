// npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/frames.ts BIOS CART OUTPUT.json
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { InputControllerPlayback } from '../../../hosts/common/input/controller_playback';
import { cartridgeMediaFromPackage } from '../../../hosts/common/cartridge_media';
import { CpuExecutionBackend } from '../../../machine/ts/machine/cpu/compiled_block';
import { asInteger, isTruthy, ValueTag, valueNil, valuePayload, valueString, valueTag } from '../../../machine/ts/machine/cpu/value';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { HeadlessGPUBackend } from '../../../machine/ts/render/headless/backend';
import { parseSystemRomImage, parseCartridgePackage } from '../../../machine/ts/rompack/image';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { CART_ROM_BASE, RAM_BASE, SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import {
  IO_SYS_SUPERVISOR_FAULT_SEQUENCE, IO_SYS_SUPERVISOR_FAULT_CAUSE, IO_SYS_SUPERVISOR_FAULT_EPC,
  IO_SYS_SUPERVISOR_FAULT_BAD_ADDRESS, IO_SYS_SUPERVISOR_FAULT_DOMAIN,
} from '../../../machine/ts/spec/bmsx/io';
import { StockStringIndex } from '../../../toolchain/ts/firmware/stock_string_index';
import { TableRecords } from '../../../toolchain/ts/firmware/stock_tables';
import { readStockGlobalValue } from '../../../toolchain/ts/firmware/stock_global_bank';
import { stockHeapManagementOffset, STOCK_ARENA_OCCUPIED_OFFSET } from '../../../toolchain/ts/firmware/stock_heap_layout';
import { environment } from './host';
import { romSizes } from './rom_sizes';

const [systemPath, cartPath, outputPath] = process.argv.slice(2);
assert.ok(systemPath && cartPath && outputPath, 'Usage: frames.ts BIOS CART OUTPUT.json');
const systemImage = parseSystemRomImage(readFileSync(systemPath));
const cartImage = parseCartridgePackage(readFileSync(cartPath));
const playback = new InputControllerPlayback();
const runtime = new Runtime({
  systemRomBytes: systemImage.bytes,
  cartridgeSlots: [cartridgeMediaFromPackage(cartImage, 0), null],
  machineModel: PSX_MACHINE_SPEC, cpuExecutionBackend: CpuExecutionBackend.Interpreter,
}, {
  sampleInputControllerSnapshot: snapshot => playback.writeInputControllerSnapshot(snapshot),
  supervisorRequestLineHigh: () => false,
  applyInputControllerVibrationEffect() {},
});
const { cpu, gxGpu: gpu, memory, scheduler } = runtime.machine;
const frames = runtime.frameScheduler;
const backend = new HeadlessGPUBackend(320, 240, PSX_MACHINE_SPEC.gxGpuVramBytes);
const strings = new StockStringIndex(memory), tables = new TableRecords(memory);
const management = stockHeapManagementOffset(memory);
const global = (name: string) => {
  const id = strings.find(name);
  return id === undefined ? valueNil() : readStockGlobalValue(memory, id);
};
const integerFields = ['mode', 'size_index', 'count', 'generation', 'steps', 'target_steps',
  'work', 'checksum', 'events', 'replacements'] as const;
type Bench = Record<typeof integerFields[number], number> & { ready: boolean; finished: boolean };
function benchState(): Bench | undefined {
  const value = global('runtime_bench');
  if (valueTag(value) !== ValueTag.Table) return undefined;
  const address = valuePayload(value);
  const field = (name: string) => {
    const id = strings.find(name);
    assert.notEqual(id, undefined, `Missing runtime_bench field name ${name}`);
    return tables.get(address, valueString(id!));
  };
  const state = { ready: isTruthy(global('runtime_bench_ready')), finished: isTruthy(field('finished')) } as Bench;
  for (const name of integerFields) {
    const value = field(name);
    assert.equal(valueTag(value), ValueTag.Integer, `runtime_bench.${name} must be Integer`);
    state[name] = asInteger(value);
  }
  return state;
}
function machineState() {
  const physicalBytes = memory.readRamRecordWord(management + STOCK_ARENA_OCCUPIED_OFFSET);
  const capacityBytes = RAM_BASE + management - memory.ramBusEnd();
  const execution = cpu.captureRuntimeState();
  return {
    tick: frames.lastTickSequence, guestDeviceCycles: scheduler.nowCycles,
    acceptedCpuCycles: scheduler.acceptedCpuCycles, nextDeviceDeadline: scheduler.nextDeadline(),
    deviceTimerDueAtBoundary: scheduler.hasDueTimer(),
    cpu: { pc: execution.pc, lastPc: execution.lastPc, domain: execution.executionCartridgeSlot,
      hardHalted: execution.hardHalted, haltedUntilIrq: execution.haltedUntilIrq,
      exceptionActive: execution.exceptionActive, memoryWriteBlocked: execution.memoryWriteBlocked,
      cause: execution.causeWord, epc: execution.epcWord, badAddress: execution.badAddressWord },
    fault: { sequence: memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE),
      cause: memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_CAUSE), epc: memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_EPC),
      badAddress: memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_BAD_ADDRESS), domain: memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_DOMAIN) },
    heap: { logicalBytes: memory.readRamRecordWord(management + 0x3f0), physicalBytes, capacityBytes,
      freeBytes: capacityBytes - physicalBytes, gcPhase: memory.readRamRecordByte(management + 0x344),
      managedObjects: memory.readRamRecordWord(management + 0x344 + 0x70) },
  };
}

let stage = 'boot', completedTickCalls = 0;
/** Existing replay tick protocol, with no CPU observer and no writes to guest state. */
function tick() {
  const before = machineState();
  let completed = false, attempts = 0, schedulerHostMs = 0, backendHostMs = 0;
  for (; (!completed || gpu.backendServicePending()) && attempts < 32; ++attempts) {
    if (gpu.backendServicePending()) {
      const start = performance.now();
      if (gpu.backendCommandDrainPending()) backend.executeGxGpuCommandDrain(gpu);
      else backend.executeGxGpuReadback(gpu);
      backendHostMs += performance.now() - start;
    }
    if (!completed) {
      const start = performance.now();
      completed = frames.runToNextLogicalTick();
      schedulerHostMs += performance.now() - start;
    }
  }
  const start = performance.now();
  backend.executeGxGpuCommandDrain(gpu);
  gpu.retirePresentedCommands();
  runtime.machine.audioController.synchronizeOutput().clear();
  backendHostMs += performance.now() - start;
  const after = machineState();
  assert.equal(after.fault.sequence, 0, `${stage}: guest supervisor fault ${JSON.stringify(after.fault)}`);
  assert.equal(after.cpu.hardHalted, false, `${stage}: CPU hard halted ${JSON.stringify(after.cpu)}`);
  assert.equal(completed, true, `${stage}: next PCRTC tick not reached in 32 backend resumptions`);
  assert.equal(after.tick, before.tick + 1, `${stage}: exactly one PCRTC tick must complete`);
  completedTickCalls++;
  return {
    ...after, guestElapsedCycles: after.guestDeviceCycles - before.guestDeviceCycles,
    cpuChargedCycles: frames.lastTickCpuUsedCycles, cpuBudgetGranted: frames.lastTickCpuBudgetGranted,
    budgetGranted: frames.lastTickBudgetGranted, budgetRemaining: frames.lastTickBudgetRemaining,
    tickBudgetDebtCycles: Math.max(0, -frames.lastTickBudgetRemaining),
    visualFrameCommitted: frames.lastTickVisualFrameCommitted,
    schedulerHostMs, backendHostMs, executionHostMs: schedulerHostMs + backendHostMs, attempts,
  };
}
const checkpoints: { stage: string; ticksSincePrevious: number; machine: ReturnType<typeof machineState>; bench?: Bench }[] = [];
let previousCheckpointTickCalls = 0;
function checkpoint() {
  checkpoints.push({ stage, ticksSincePrevious: completedTickCalls - previousCheckpointTickCalls,
    machine: machineState(), bench: benchState() });
  previousCheckpointTickCalls = completedTickCalls;
}
function waitFor(predicate: (state: Bench | undefined) => boolean, maximumTicks = 500) {
  for (let count = 0; count < maximumTicks && !predicate(benchState()); ++count) tick();
  assert.ok(predicate(benchState()), `${stage}: readiness timeout after ${maximumTicks} PCRTC ticks; ${JSON.stringify(benchState())}`);
}
function press(code: string, expectedCount: number) {
  stage = `${code}-${expectedCount}`;
  playback.setKeyboardKey(code, true);
  for (let count = 0; count < 40; ++count) tick();
  waitFor(state => state?.mode === 2 && state.count === expectedCount);
  playback.setKeyboardKey(code, false);
  for (let count = 0; count < 40; ++count) tick();
  // count/mode change at reset entry; one completed update proves construction has progressed past reset.
  waitFor(state => state?.mode === 2 && state.count === expectedCount && state.steps >= 1);
  checkpoint();
}

const samples: (ReturnType<typeof tick> & { nominalWorldUpdateDueCount: number; stepDelta: number;
  workDelta: number; before: Bench; after: Bench })[] = [];
const provenance = {
  baseCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  environment: environment(),
  systemRom: { file: basename(systemPath), ...romSizes(systemImage, SYSTEM_ROM_BASE) },
  cartridgeRom: { file: basename(cartPath), ...romSizes(cartImage, CART_ROM_BASE) },
  workload: 'Production BIOS and runtime_bench, physical Left/Up/Up, world mode with 512 rows, 16 PCRTC ticks',
  readiness: { maximumTicksPerWait: 500, minimumKeyDownTicks: 40, keyUpTicks: 40, maximumBackendResumptionsPerTick: 32 },
  scope: 'TS interpreter, real devices and scheduler, software VRAM commands/readback. No CPU execution observer; state inspection is outside execution timers. No scanout, window presentation, audio sink or host pacing. Preparation is outside measured ticks.',
  semantics: {
    cpuChargedCycles: 'Frame scheduler CPU charge, including guest DMA/MMIO waits; not a retired-instruction counter.',
    nominalWorldUpdateDueCount: 'One configured interval opportunity per PCRTC edge. The cart has no retained due/backlog counter; world:update follows vblank.wait. This is not a count of admitted callbacks or deadline violations.',
    stepDelta: 'Completed simulation updates between hardware boundaries. Zero is observed throughput, not proof of a missed device deadline.',
    tickBudgetDebtCycles: 'Negative signed frame-grant balance at the boundary, not the maximum instruction overshoot of a device deadline.',
    state: 'Guest field stores are separate instructions; a PCRTC boundary may split steps/work/checksum publication. Preserve raw fields without an atomic-snapshot equality assertion.',
    heap: 'Logical charge and allocator occupied/free bytes sampled at boundaries; not continuous peaks or live-set measurement.',
  },
};
try {
  runtime.boot();
  waitFor(state => state?.ready === true);
  checkpoint();
  press('ArrowLeft', 16);
  press('ArrowUp', 128);
  press('ArrowUp', 512);
  stage = 'measure-world-512';
  for (let index = 0; index < 16; ++index) {
    const before = benchState()!;
    assert.equal(before.ready, true); assert.equal(before.mode, 2); assert.equal(before.count, 512);
    assert.equal(before.finished, false, 'The bounded sample must start inside the 256-update workload');
    const measured = tick(), after = benchState()!;
    assert.equal(after.mode, 2); assert.equal(after.count, 512); assert.equal(after.generation, before.generation);
    assert.equal(after.finished, false, 'The bounded sample must remain inside the workload');
    samples.push({ ...measured, nominalWorldUpdateDueCount: 1, stepDelta: after.steps - before.steps,
      workDelta: after.work - before.work, before, after });
  }
  checkpoint();
  const sum = (field: 'stepDelta' | 'workDelta' | 'guestElapsedCycles' | 'cpuChargedCycles' | 'executionHostMs') =>
    samples.reduce((total, sample) => total + sample[field], 0);
  writeFileSync(outputPath, JSON.stringify({ ...provenance, status: 'passed', checkpoints, samples,
    totals: { measuredPcrtcTicks: samples.length, nominalWorldUpdateDueCount: samples.length,
      completedUpdates: sum('stepDelta'), completedWorkDelta: sum('workDelta'),
      ticksWithoutCompletedUpdate: samples.filter(sample => sample.stepDelta === 0).length,
      boundariesWithDueDeviceTimer: samples.filter(sample => sample.deviceTimerDueAtBoundary).length,
      guestElapsedCycles: sum('guestElapsedCycles'), cpuChargedCycles: sum('cpuChargedCycles'),
      executionHostMs: sum('executionHostMs'), peakTickBudgetDebtCycles: Math.max(...samples.map(sample => sample.tickBudgetDebtCycles)),
      minimumSampledFreeHeapBytes: Math.min(...samples.map(sample => sample.heap.freeBytes)) },
    processMaxRssKiB: process.resourceUsage().maxRSS,
  }, null, 2) + '\n');
  console.log(JSON.stringify({ status: 'passed', output: outputPath, measuredPcrtcTicks: 16,
    completedUpdates: sum('stepDelta'), completedWorkDelta: sum('workDelta') }));
} catch (error) {
  writeFileSync(outputPath, JSON.stringify({ ...provenance, status: 'failed', stage, completedTickCalls,
    checkpoints, samples, failureMachine: machineState(),
    failure: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : String(error),
    processMaxRssKiB: process.resourceUsage().maxRSS,
  }, null, 2) + '\n');
  throw error;
}
