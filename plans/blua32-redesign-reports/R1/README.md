# R1 — reproducible acceptance evidence

The [integration report](../R1.md) explains the contracts and results. The
[validation register](../R1-validation.json) records test selections, exact
baseline failures, component evidence and available process exits. Overlapping
test selections are not added into a single project-wide pass count.

## Data groups

| Files | Meaning |
| --- | --- |
| `comparison.json` | All 133 R1 budget, representation and product checks pass. |
| `reference/` | Fresh assignment-00 production baseline, including world/kernel counters, three observer-free host runs, three cold System/Pietious trials and ROM sizes. |
| `records/` | Corresponding R1 results; the final frame and gameplay results use the cartridge with the corrected `LUA RECORDS` caption. |
| `initial-cold/` | The entire earlier cold series, including its two failed System budgets. No individual trial was substituted. |
| `before-caption/` | Earlier successful frame/gameplay results, retained separately from the final product ROM. |
| `source-freeze.json` | Public checkpoint, local measured tree, changed-source hashes and the exact later caption-only delta. |
| `emission-identity.json` | Complete System/Pietious ROM equivalence across the debug optimizations; runtime_bench equivalence before the caption change and the final ROM identity afterwards. |
| `inventory.json` | Final tracked consumer and Lua parse census, including the single known baseline parse error. |
| `reference-harness.json`, `reference-harness.patch` | Exact measurement-only changes in the assignment-00 checkout; production sources remain at `573e333`. |
| `validation/` | Available full logs and the small recorded equivalence probe. Unavailable original process exit fields remain null in the register. |

The frozen Table source and equivalence probe are saved as `.txt` snapshots.
They are evidence, not additional authored source owners. Copy the Table snapshot
to the `addedFile` path from `reference-harness.json` when recreating that checkout.
The original Table source also remains at
`tests/benchmarks/blua32_redesign/kernels-table.lua`.

## Reproduce

Use the existing bounded commands in the
[probe recipe](../../../tests/benchmarks/blua32_redesign/README.md). Timing trials
must run sequentially with other heavy jobs stopped. `cold-trial-order.sh` is
the exact captured invocation from the measurement environment; its absolute
paths are provenance. The recipe exposes repository, store and output arguments
for a fresh environment.

To validate the stored datasets without rebuilding:

```sh
npm run test:exec -- node tests/benchmarks/blua32_redesign/compare-r1.mjs \
  plans/blua32-redesign-reports/R1/reference \
  plans/blua32-redesign-reports/R1/records \
  /tmp/blua32-r1-comparison.json
```

The cold source is published at checkpoint
`5be39b6480c5b3be842bd25da7d857750e68fa2b`; the final caption correction is in
`692b3d81f14e0fc7a71f0cb094005390ac784576`. Individual `baseCommit` fields retain
the local execution commits. Source hashes and those public checkpoint trees
make the content relationship explicit; a local commit label is not presented
as an independently published master commit.

Guest cycles and heaps come from delimited instrumented workloads. Host medians
come from separate observer-free processes. Final caption-validation jobs prove
functional results and device counters, not host performance. The memory cap
remained 8 GiB throughout. There is no full-suite, mobile-performance or
zero-baseline-failure claim.
