// Audit the observed Buffer allocation/alias contract; no host timing claim.
// npm run test:exec -- node tests/benchmarks/blua32_redesign/compare-buffers.mjs INPUT OUTPUT
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const [inputPath, outputPath] = process.argv.slice(2);
assert.ok(inputPath && outputPath, 'Buffer measurement and output paths required');
const data = JSON.parse(readFileSync(inputPath, 'utf8'));
const checks = [];
const same = (name, actual, expected) => checks.push({ name, actual, expected, passed: isDeepStrictEqual(actual, expected) });
const phase = name => {
  const found = data.phases.find(row => row.name === name);
  assert.ok(found, name);
  return found;
};
const categoryCycles = (row, name) => row.categories[name]?.cycles ?? 0;
same('source hash', data.sourceSha256, createHash('sha256').update(readFileSync(data.sourceFile)).digest('hex'));
same('memory cap', data.environment.memoryMax, '8589934592');
same('ordinary compiler optimization', data.environment.optLevel, 3);
same('alias, prefix, fill, inline Value and collection results', data.result,
  [8, 0, 32, 7, 11, 4, 43, 1024, 2, 1, 17, 13, 43, 1]);
for (const [name, arrayBytes] of [['scalar-construction', 48], ['reference-construction', 24], ['inline-construction', 32]]) {
  const row = phase(name);
  same(`${name}: two physical allocations`, row.allocation.allocations, 2);
  same(`${name}: one Buffer record`, row.objects['13']?.count, 1);
  same(`${name}: ordinary 24-byte record body`, row.objects['13']?.declaredBodyBytes, 24);
  same(`${name}: one array`, row.objects['14']?.count, 1);
  same(`${name}: array body bytes`, row.objects['14']?.declaredBodyBytes, arrayBytes);
  same(`${name}: no Table objects`, row.objects['6']?.count ?? 0, 0);
  same(`${name}: no Table dispatch`, categoryCycles(row, 'table'), 0);
  same(`${name}: no separate backings`, Object.values(row.objects).reduce((sum, object) => sum + object.backings, 0), 0);
}
for (const [name, arrayBytes] of [['scalar-grow-8-to-32', 144], ['scalar-shrink-32-to-4', 32],
  ['reference-grow-2-to-1024', 4112], ['inline-grow-1-to-4', 80]]) {
  const row = phase(name);
  same(`${name}: one physical allocation`, row.allocation.allocations, 1);
  same(`${name}: no in-place allocator resize`, row.allocation.resizes, 0);
  same(`${name}: existing Buffer identity`, row.objects['13']?.count ?? 0, 0);
  same(`${name}: one replacement array`, row.objects['14']?.count, 1);
  same(`${name}: replacement body bytes`, row.objects['14']?.declaredBodyBytes, arrayBytes);
  same(`${name}: no Table objects`, row.objects['6']?.count ?? 0, 0);
  same(`${name}: no Table dispatch`, categoryCycles(row, 'table'), 0);
  same(`${name}: no separate backing`, row.objects['14']?.backings, 0);
  same(`${name}: ordinary publication barrier executed`, categoryCycles(row, 'gc.barrier') > 0, true);
}
for (const name of ['scalar-access', 'reference-access']) {
  const row = phase(name);
  same(`${name}: no allocation`, row.allocation.allocations, 0);
  same(`${name}: no allocator resize`, row.allocation.resizes, 0);
  same(`${name}: no Table dispatch`, categoryCycles(row, 'table'), 0);
}
same('scalar access needs no reference barrier', categoryCycles(phase('scalar-access'), 'gc.barrier'), 0);
same('reference access uses the ordinary barrier', categoryCycles(phase('reference-access'), 'gc.barrier') > 0, true);
const collected = phase('collect-aliases');
same('collection visits Buffer record edges', collected.tracing.recordEdges > 0, true);
same('collection visits the reference-array extent', collected.tracing.arrayEdges >= 1024, true);
same('collection accounts for scalar arrays', collected.tracing.scalarArrayPops > 0, true);
const result = { status: checks.every(row => row.passed) ? 'passed' : 'failed', sourceCommit: data.baseCommit,
  measuredSource: data.sourceFile, sourceSha256: data.sourceSha256, environment: data.environment,
  scope: 'Additional Buffer contract checks; the original 153 array and production budget checks remain separate and unchanged.',
  phases: data.phases.map(row => ({ name: row.name, cycles: row.cycles, allocations: row.allocation.allocations,
    allocatedBytes: row.allocation.allocatedBytes, tableCycles: categoryCycles(row, 'table') })), checks };
writeFileSync(outputPath, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ status: result.status, checks: checks.length, failed: checks.filter(row => !row.passed) }));
assert.equal(result.status, 'passed');
