import { randomUUID } from 'node:crypto';
import { writeFile, rm } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { cpus, release } from 'node:os';
import { getHeapSpaceStatistics, getHeapStatistics } from 'node:v8';
const { RomArtifactStore } = await import(pathToFileURL(resolve('scripts/rompacker/artifacts.ts')).href);
const { prepareMediaBuild } = await import(pathToFileURL(resolve('scripts/rompacker/build.ts')).href);
const { collectOfflineBuilds } = await import(pathToFileURL(resolve('hosts/node/builds/maintenance.ts')).href);

const [target, storeDirectory, outputDirectory, reportPath, biosMode = 'empty-store'] = process.argv.slice(2);
if (!target || !storeDirectory || !outputDirectory || !reportPath) throw new Error('target store output report required');
assert.ok(biosMode === 'empty-store' || biosMode === 'prepared-bios');
assert.equal(existsSync(storeDirectory), biosMode === 'prepared-bios', 'use a new store, or explicitly name prepared-bios after building system');
assert.ok(biosMode !== 'prepared-bios' || target !== 'system');
const start = performance.now();
const phases: any[] = [];
let previous = start;
const report = (event: any) => {
  if (event.type !== 'phase') return;
  const now = performance.now();
  if (phases.length) phases[phases.length - 1].milliseconds = now - previous;
  const memory = process.memoryUsage();
  phases.push({ name: event.message, at: now - start, heapUsed: memory.heapUsed, rss: memory.rss,
    v8Heap:getHeapStatistics(),v8Spaces:getHeapSpaceStatistics() });
  previous = now;
  process.stdout.write(JSON.stringify({phase: event.message, elapsedMs: Math.round(now - start), rssMiB: Math.round(memory.rss / 1048576)}) + '\n');
};
const store = new RomArtifactStore(storeDirectory);
const stage = store.staging(randomUUID());
let artifact, reused;
try {
  await store.withSharedAccess(async () => {
    const selection = target === 'system' ? { domain: 'system' as const } : { domain: 'cart' as const, target };
    const result = await prepareMediaBuild({ ...selection, debug: true, optLevel: 3, force: false, inputAccess: { kind: 'filesystem' } }, store, stage, report);
    artifact = result.artifact.id; reused = result.reused;
    assert.equal(reused, false, 'a reused artifact is not a cold compile');
    if (!result.reused) {
      report({type:'phase',message:'Publish artifact'});
      await store.publish(stage, result.artifact);
    }
    await store.retainCurrent(result.artifact);
    report({type:'phase',message:'Export artifact'});
    await store.export(result.artifact, outputDirectory);
    await store.retainExport(result.artifact, outputDirectory);
  });
  const buildMs = performance.now() - start;
  if (biosMode === 'prepared-bios') assert.equal(phases.some(phase => phase.name === 'Compile system Lua'),false,
    'prepared BIOS must be reused; do not silently include its compile time in the cartridge trial');
  report({type:'phase',message:'Collect offline artifacts'});
  await collectOfflineBuilds(store, true);
  phases[phases.length - 1].milliseconds = performance.now() - previous;
  const summary = { target, node: process.version,
    baseCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
    environment:{platform:process.platform,arch:process.arch,kernel:release(),cpu:cpus()[0].model,
      memoryMax:readFileSync('/sys/fs/cgroup/memory.max','utf8').trim(),optLevel:3,debug:true},
    store:biosMode,process:'fresh',buildMs, totalMs: performance.now() - start,
    peakRssKiB: process.resourceUsage().maxRSS, cpu: process.cpuUsage(), artifact, reused, phases };
  await writeFile(reportPath, JSON.stringify(summary, null, 2));
  process.stdout.write(JSON.stringify(summary) + '\n');
} finally {
  await rm(stage, { recursive: true, force: true });
}
