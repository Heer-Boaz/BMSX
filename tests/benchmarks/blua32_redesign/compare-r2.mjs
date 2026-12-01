// Compare the unchanged assignment-00 budgets against fresh, paired R2 runs.
// npm run test:exec -- node tests/benchmarks/blua32_redesign/compare-r2.mjs R1 R2 OUTPUT
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [baselineDirectory, candidateDirectory, outputPath] = process.argv.slice(2);
assert.ok(baselineDirectory && candidateDirectory && outputPath, 'R1 R2 OUTPUT required');
const read = (directory, file) => JSON.parse(readFileSync(join(directory, file), 'utf8'));
const baseline = read(baselineDirectory, 'world.json'), candidate = read(candidateDirectory, 'world.json');
const beforeKernels = read(baselineDirectory, 'kernels.json'), afterKernels = read(candidateDirectory, 'kernels.json');
const median = values => [...values].sort((a, b) => a - b)[1];
const checks = [];
const check = (name, actual, limit) => checks.push({ name, actual, maximum: limit, passed: actual <= limit });
const atLeast = (name, actual, limit) => checks.push({ name, actual, minimum: limit, passed: actual >= limit });
const same = (name, actual, expected) => checks.push({ name, actual, expected, passed: JSON.stringify(actual) === JSON.stringify(expected) });
const phase = (data, name) => { const result = data.phases.find(row => row.name === name); assert.ok(result, name); return result; };
const physicalAfter = (data, name) => data.boundaries[data.phases.findIndex(row => row.name === name) + 1].heap.physicalBytes;
const metrics = data => ({
  guestCycles: data.totalCycles,
  markerFreeInstructions: data.phases.reduce((sum, row) => sum + row.instructions, 0),
  peakPhysicalBytes: Math.max(...data.phases.map(row => row.peakPhysicalBytes)),
  peakLogicalBytes: Math.max(...data.phases.map(row => row.peakLogicalBytes)),
  afterLiveCollectionPhysicalBytes: physicalAfter(data, 'collect-live'),
  finalPhysicalBytes: data.finalHeap.physicalBytes,
  finalLogicalBytes: data.finalHeap.logicalBytes,
  allocations: data.phases.reduce((sum, row) => sum + row.allocation.allocations, 0),
  arraySlots: data.phases.reduce((sum, row) => sum + row.tracing.arraySlots, 0),
  hashSlots: data.phases.reduce((sum, row) => sum + row.tracing.hashSlots, 0),
  recordEdges: data.phases.reduce((sum, row) => sum + row.tracing.recordEdges, 0),
  arrayEdges: data.phases.reduce((sum, row) => sum + (row.tracing.arrayEdges ?? 0), 0),
  scalarArrayPops: data.phases.reduce((sum, row) => sum + (row.tracing.scalarArrayPops ?? 0), 0),
  epochsStarted: data.gc.starts, epochsCompleted: data.gc.completions,
});
const before = metrics(baseline), after = metrics(candidate);
same('world result', candidate.result, baseline.result);
for (const key of ['node', 'platform', 'arch', 'kernel', 'cpu', 'memoryMax', 'optLevel', 'debug', 'cpuBackend'])
  same(`world environment ${key}`, candidate.environment[key], baseline.environment[key]);
const budgets = { guestCycles: 293050987, markerFreeInstructions: 140843109, peakPhysicalBytes: 1644936,
  peakLogicalBytes: 1245292, afterLiveCollectionPhysicalBytes: 795784, finalPhysicalBytes: 145680 };
for (const [key, maximum] of Object.entries(budgets)) check(`world ${key}`, after[key], maximum);
same('kernel results', afterKernels.result, beforeKernels.result);
same('retained R1 constructor', beforeKernels.retainedConstructor, true);
same('retained R1 suspended root', beforeKernels.retainedSuspendedRoot, true);
const kernelNames = ['scalar-array-equivalent', 'reference-array-equivalent'];
const kernels = kernelNames.map(name => {
  const before = phase(beforeKernels, name), after = phase(afterKernels, name);
  check(`kernel ${name} static bytes`, after.staticSourceBytes, before.staticSourceBytes);
  return { name, before: { cycles: before.cycles, staticSourceBytes: before.staticSourceBytes, allocations: before.allocation.allocations },
    after: { cycles: after.cycles, staticSourceBytes: after.staticSourceBytes, allocations: after.allocation.allocations } };
});
for (const name of [...kernelNames, 'record-equivalent-scalar-write', 'record-equivalent-scalar-read']) {
  const row = phase(afterKernels, name);
  same(`${name} allocations`, row.allocation.allocations, 0);
  if (name !== 'reference-array-equivalent') same(`${name} barrier cycles`, row.categories['gc.barrier']?.cycles ?? 0, 0);
  same(`${name} Table cycles`, row.categories.table?.cycles ?? 0, 0);
}
const constructor = phase(afterKernels, 'allocating-rhs-constructor');
same('constructor allocations', constructor.allocation.allocations, 3);
same('constructor record bodies', constructor.objects['13'].count, 3);
same('constructor declared body bytes', constructor.objects['13'].declaredBodyBytes, 72);
same('constructor backings', constructor.objects['13'].backings, 0);
for (const name of ['construct-512', 'reconstruct-512']) {
  const a = phase(baseline, name), b = phase(candidate, name);
  same(`${name} records`, b.objects['13'].count, 1536);
  same(`${name} removed Tables`, a.objects['6'].count - b.objects['6'].count, 514);
  same(`${name} removed initial Table backings`, a.objects['6'].backings - b.objects['6'].backings, 512);
  same(`${name} record declared body bytes`, b.objects['13'].declaredBodyBytes, 512 * (40 + 24 + 32));
  same(`${name} record backings`, b.objects['13'].backings, 0);
  same(`${name} arrays`, b.objects['14'].count, 514);
  same(`${name} array declared body bytes`, b.objects['14'].declaredBodyBytes, 512 * 48 + 16 + 16 + 512 * 4);
  same(`${name} array backings`, b.objects['14'].backings, 0);
}
atLeast('world array edges traced', after.arrayEdges, 1);
atLeast('world scalar arrays visited', after.scalarArrayPops, 1);
same('R1 kernel variant', beforeKernels.variant, 'record');
same('R2 kernel variant', afterKernels.variant, 'array');
const cold = [];
for (const target of ['system', 'pietious']) {
  const runs = directory => [1, 2, 3].map(trial => read(directory, `${target}-${trial}.json`));
  const original = runs(baselineDirectory), updated = runs(candidateDirectory);
  for (const [side, rows] of [['baseline', original], ['R2', updated]]) for (const [index, row] of rows.entries()) {
    if (index > 0) same(`${target} ${side} trial ${index + 1} artifact`, row.artifact, rows[0].artifact);
    same(`${target} ${side} trial ${index + 1} cold`, row.reused, false);
    same(`${target} ${side} trial ${index + 1} store`, row.store, target === 'system' ? 'empty-store' : 'prepared-bios');
    same(`${target} ${side} trial ${index + 1} cap`, row.environment.memoryMax, '8589934592');
    same(`${target} ${side} trial ${index + 1} host`, [row.node, row.environment.cpu, row.environment.kernel],
      [candidate.environment.node, candidate.environment.cpu, candidate.environment.kernel]);
  }
  const lua = rows => rows.map(row => {
    const p = row.phases.find(phase => phase.name === (target === 'system' ? 'Compile system Lua' : 'Compile cartridge Lua'));
    assert.ok(p); return p.milliseconds;
  });
  const values = rows => ({ luaMs: median(lua(rows)), buildMs: median(rows.map(row => row.buildMs)), peakRssKiB: median(rows.map(row => row.peakRssKiB)) });
  const a = values(original), b = values(updated), ratios = {};
  for (const name of Object.keys(a)) { ratios[name] = b[name] / a[name]; check(`${target} median ${name} ratio`, ratios[name], 1.10); }
  cold.push({ target, baseline: a, candidate: b, ratios });
}
const hosts = directory => [1, 2, 3].map(trial => read(directory, `world-host-${trial}.json`));
const originalHosts = hosts(baselineDirectory), updatedHosts = hosts(candidateDirectory);
for (const [side, rows, observed] of [['baseline', originalHosts, baseline], ['R2', updatedHosts, candidate]]) {
  for (const [index, row] of rows.entries()) {
    same(`${side} host ${index + 1} cycles`, row.totalCycles, observed.totalCycles);
    same(`${side} host ${index + 1} result`, row.result, observed.result);
    for (const key of ['physicalBytes', 'logicalBytes']) same(`${side} host ${index + 1} ${key}`, row.finalHeap[key], observed.finalHeap[key]);
  }
}
const frames = read(candidateDirectory, 'frames.json'), oracles = read(candidateDirectory, 'oracles.json');
same('production frames status', frames.status, 'passed');
same('production PCRTC ticks', frames.totals.measuredPcrtcTicks, 16);
atLeast('production minimum completed updates', frames.totals.completedUpdates, 2);
atLeast('production minimum completed work', frames.totals.completedWorkDelta, 1024);
same('production due timers', frames.totals.boundariesWithDueDeviceTimer, 0);
same('production grant debt', frames.totals.peakTickBudgetDebtCycles, 0);
same('production oracles status', oracles.status, 'passed');
same('production oracle count', oracles.cases.length, 3);
for (const row of oracles.cases) same(row.name, row.state, 'passed');
const result = { status: checks.every(row => row.passed) ? 'passed' : 'failed',
  baselineCommit: baseline.baseCommit, candidateCommit: candidate.baseCommit, environment: candidate.environment,
  world: { baseline: before, candidate: after }, kernels, cold,
  host: { baselineMedianMs: median(originalHosts.map(row => row.hostUnobservedMs)), candidateMedianMs: median(updatedHosts.map(row => row.hostUnobservedMs)),
    baselineCompileBootMedianMs: median(originalHosts.map(row => row.compileBootMs)), candidateCompileBootMedianMs: median(updatedHosts.map(row => row.compileBootMs)) },
  frames: frames.totals, oracles: oracles.cases, checks };
writeFileSync(outputPath, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ status: result.status, checks: checks.length, failed: checks.filter(row => !row.passed), cold, world: result.world, host: result.host }));
assert.equal(result.status, 'passed', 'Every assignment-00 R2 budget remains binding; see the comparison output');
