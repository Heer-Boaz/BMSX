// Verify the archived checkpoint without rerunning its performance measurements.
// npm run test:exec -- node tests/benchmarks/blua32_redesign/verify-r2.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync('plans/blua32-redesign-reports/R2-validation.json', 'utf8'));
const verify = entries => {
  for (const entry of entries) {
    const bytes = readFileSync(entry.path);
    assert.equal(bytes.length, entry.bytes, `${entry.path}: byte count`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, `${entry.path}: SHA256`);
  }
  return entries.length;
};
const sources = verify(manifest.sourceFreeze.files), evidence = verify(manifest.artifacts);
for (const path of manifest.sourceFreeze.deleted) assert.equal(existsSync(path), false, `${path}: replaced owner must remain deleted`);
assert.equal(manifest.status, 'accepted', 'Complete R2 acceptance includes the Buffer obligation');

const acceptance = entry => {
  assert.equal(entry.status, 'passed', `${entry.result}: registered acceptance status`);
  assert.ok(Number.isSafeInteger(entry.checks) && entry.checks > 0, `${entry.result}: registered check count`);
  assert.ok(manifest.artifacts.some(artifact => artifact.path === entry.result), `${entry.result}: hashed acceptance artifact`);
  const result = JSON.parse(readFileSync(entry.result, 'utf8'));
  assert.equal(result.status, 'passed', `${entry.result}: acceptance status`);
  assert.equal(result.checks.length, entry.checks, `${entry.result}: acceptance check count`);
  for (const check of result.checks) assert.equal(check.passed, true, `${entry.result}: ${check.name}`);
  return result;
};
assert.equal(manifest.arrayAcceptance.result, 'plans/blua32-redesign-reports/R2/comparison.json');
assert.equal(manifest.arrayAcceptance.checks, 153, 'The complete array comparison retains all 153 checks');
const comparison = acceptance(manifest.arrayAcceptance);
assert.equal(manifest.bufferAcceptance.result, 'plans/blua32-redesign-reports/R2/buffer-comparison.json');
const buffer = acceptance(manifest.bufferAcceptance), bufferNames = new Set();
for (const check of buffer.checks) {
  assert.ok(typeof check.name === 'string' && check.name.length > 0, 'Buffer checks have an explicit name');
  assert.equal(bufferNames.has(check.name), false, `${check.name}: duplicate Buffer check`);
  bufferNames.add(check.name);
  assert.ok(Object.hasOwn(check, 'actual'), `${check.name}: recorded actual result`);
  const expected = Object.hasOwn(check, 'expected'), maximum = Object.hasOwn(check, 'maximum');
  assert.notEqual(expected, maximum, `${check.name}: exactly one expected result or maximum`);
  if (expected) assert.deepEqual(check.actual, check.expected, check.name);
  else {
    assert.ok(Number.isFinite(check.actual) && Number.isFinite(check.maximum), `${check.name}: finite measured value and maximum`);
    assert.ok(check.actual <= check.maximum, `${check.name}: ${check.actual} exceeds ${check.maximum}`);
  }
}
console.log(JSON.stringify({ sources, deletedOwners: manifest.sourceFreeze.deleted.length, evidence,
  acceptanceChecks: comparison.checks.length, arrayAcceptance: comparison.status,
  bufferAcceptanceChecks: buffer.checks.length, bufferAcceptance: buffer.status, phaseStatus: manifest.status }));
