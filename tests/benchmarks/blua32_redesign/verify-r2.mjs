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
const comparison = JSON.parse(readFileSync('plans/blua32-redesign-reports/R2/comparison.json', 'utf8'));
assert.equal(comparison.status, 'passed');
assert.equal(comparison.checks.length, manifest.arrayAcceptance.checks);
assert.ok(comparison.checks.every(check => check.passed));
assert.equal(manifest.status, 'blocked-buffer-activation', 'The checkpoint must retain its unresolved phase obligation');
console.log(JSON.stringify({ sources, deletedOwners: manifest.sourceFreeze.deleted.length, evidence,
  acceptanceChecks: comparison.checks.length, arrayAcceptance: comparison.status, phaseStatus: manifest.status }));
