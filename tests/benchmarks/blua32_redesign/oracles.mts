// npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/oracles.mts BIOS CART OUTPUT.json [CASE]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DEFAULT_TEST_BUDGETS } from '../../../ide/testing/execution';
import { PSX_CPU_FREQ_HZ } from '../../../machine/ts/spec/bmsx/model';
import { runGuestTests } from '../../../scripts/bootrom/platforms/hostrunner/test_runner';
import { environment } from './host';

const [systemPath, cartPath, outputPath, caseName] = process.argv.slice(2);
assert.ok(systemPath && cartPath && outputPath, 'Usage: oracles.ts BIOS CART OUTPUT.json [CASE]');
const sourcePath = 'tests/carts/runtime_bench/determinism_assert.lua';
const systemRom = readFileSync(systemPath), cartRom = readFileSync(cartPath);
const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
// Four 256-update runs, each bounded by 3,000 ticks at 512 rows, plus 2,000
// ticks for boot, physical selection and restart. These are workload-specific
// TestRun options; the ordinary runner defaults and memory cap are unchanged.
const budgets = { ...DEFAULT_TEST_BUDGETS, caseTicks: 14_000, caseCycles: PSX_CPU_FREQ_HZ * 300 };
const captures = join(dirname(outputPath), basename(outputPath, '.json') + '-captures');
const provenance = {
  baseCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  environment: environment(),
  source: { path: sourcePath, sha256: sha256(readFileSync(sourcePath)) },
  systemRom: { file: basename(systemPath), sha256: sha256(systemRom) },
  cartridgeRom: { file: basename(cartPath), sha256: sha256(cartRom) },
  workload: { rows: [16, 128, 512], updatesPerRun: 256, runsPerCase: 4, comparedFieldsPerRow: 15,
    modes: ['world draw', 'world no draw', 'plain records', 'plain restart'], caseName },
  budgets, wallClockLimitMs: 1_200_000,
  scope: 'Existing TestRun/OffscreenMachine, real BIOS and devices, physical input and guest assertions. No host writes to gameplay state, CPU observer or host performance claim.',
};
mkdirSync(dirname(outputPath), { recursive: true });
try {
  const cases = await runGuestTests(systemRom, [cartRom, null], sourcePath, captures,
    provenance.wallClockLimitMs, caseName, budgets);
  assert.equal(cases.length, caseName === undefined ? 3 : 1, 'Every selected oracle must publish a measurement');
  for (const measured of cases) {
    assert.ok(measured.machineCycles > measured.bootCycles, `${measured.name}: final cycles must precede machine reuse`);
    assert.ok(measured.logicalTicks > 0, `${measured.name}: final ticks must precede machine reuse`);
  }
  writeFileSync(outputPath, JSON.stringify({ ...provenance, status: 'passed', cases }, null, 2) + '\n');
  console.log(JSON.stringify({ status: 'passed', output: outputPath, cases: cases.length }));
} catch (error) {
  writeFileSync(outputPath, JSON.stringify({ ...provenance, status: 'failed',
    failure: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : String(error),
  }, null, 2) + '\n');
  throw error;
}
