# Runtime ownership and independent validation

## Basis and status

This follow-up starts at `2d13c0e90d8a381cebaf67fcf89d11f37cae3cba` on
`feature/a7-grant-heap-contracts-20261202`. A fresh fetch still found master at
`fc77f7bb9`. The user requested an implementation based on sound ownership and
established runtime techniques, and retains the merge to master.

The production changes below are implemented. The test migration and integration
validation are still in progress at this checkpoint. Earlier green results do
not establish that the revised tests and final source have all passed.

## Review findings and changes

### Immutable constructor data belongs to compilation

The compiler already captures image constants for the worker. The old native
constructor nevertheless reread and compared every key on every allocation,
then bound its placement lazily. The region already belongs to one execution
image, so this runtime cache duplicated an existing ownership guarantee.

The record planner now consumes those frozen constants and stores exact keys
and their prepared layout in its immutable plan. Duplicate keys are identified
at compilation and retain ordinary ordered assignments. Runtime `bindKeys`,
`keysBound`, key-selector storage and their implementation file are removed.

Restore replaces execution images; media replacement retires their code and
worker results. The existing lifetime therefore owns these constants without a
new generation counter, guard or cache. Owning tests cover worker capture,
restore/recompilation, replacement and duplicate strings.

The generic table implementation remains the existing array plus chained-scatter
hash table. Lua uses the same broad algorithm and main-position invariant; no
evidence justified replacing that owner. The compiler-owned template approach is
consistent with Luau's documented table-template and capacity optimizations.

Primary references:

- [Lua table implementation](https://www.lua.org/source/5.4/ltable.c.html).
- [Luau performance: creating and modifying tables](https://luau.org/performance/#creating-and-modifying-tables).

The ownership choice for BMSX is an inference from its actual frozen-image
architecture; these sources do not prescribe BMSX's exact representation.

### A constructor owns its bulk write

The constructor owns the entire initially empty hash backing. Its fill operation
now uses the existing bulk-write storage path and marks the written range once,
followed by the existing GC barrier. It no longer issues separate history/code
notifications for every key, value and chain link. All-nil construction performs
no node writes and therefore no range notification or barrier. The existing
range owner handles crossing history groups and pages.

### Native execution owns its local Top

The native code keeps the existing register Top in its native stack frame beside
the budget, as the JS compiler already does with local `T`. Gate entry binds the
value; real exits and C-helper publication transfer it. Returning builtins and
open VARARG preserve their existing Top resets.

This removes a repeated run-state pointer load when updating Top inside native
code. There is no new machine field, snapshot field, cold-entry discriminator
or duplicate compiled body. Unconditional inheritance of a predecessor's Top
was rejected because a legitimate cold entry can start with a different Top.

### Inline memory access stays in its source group

Ordinary backed RAM/ROM access no longer introduces an unconditional execution
checkpoint. Both generated backends already guard alignment, the complete live
memory extent and the public RAM fence. Stores check code/history watch pages
before writing, including both pages of an F64 store and every counted-store
page. A failed guard still exits to the existing bus owner with its exact
executed prefix, debit and fault location.

MMIO, blocked writes, source-code changes and bus faults retain their real
publication/redispatch owners. No additional hot guard or ledger is introduced.
The finite compiler source bound remains; its numerical setting is compiler
policy rather than an emulated-machine promise about tiny grants.

### Tests observe executions instead of repairing their differences

The former `runCpuParity` was a workaround: after one shared offer it used the
JIT's reported debit to advance the interpreter with one-cycle offers, then
rewrote the interpreter's remaining budget. A periodic loop could hide a wrong
JIT debit by arriving at the same PC after a different number of iterations.

That helper is removed in TS and C++. Fixed-offer fixtures execute exactly their
declared offer. Finite fixtures independently run to return, HALT or a fault.
Priced loop fixtures choose their complete work and funding schedule in advance;
each backend carries only its own credit/debt between offers. The driver never
writes CPU state and never chooses work from the other backend's report.

Semantic observations name the values, identity relationships, table mappings,
public writes and fault details relevant to each fixture. Exact own snapshot and
replay checks remain. Arbitrary heap usage, pacing fields, backing bytes and
inactive storage are not a substitute for these observations.

The changed tests have already exposed invalid old fixtures. A supposed inline
RAM-store probe addressed private heap storage and only compared two matching
bus faults. Its replacement checks a real public RAM write. Another producer
fixture cleared its next arithmetic input, so it repeatedly trapped instead of
testing the intended consumer. Its replacement reaches an explicit HALT and
checks the actual produced values.

## Validation environment and performance boundary

All builds and tests use the unchanged npm gate and actual 8 GiB cgroup limit.
The existing hierarchy is mounted read-only inside a private namespace; no limit
is raised. C++ builds use at most two workers, with one owner per build directory.

The initial revised native matrix built all 49 selected targets, then passed
38 of 64 checks. Remaining failures are being migrated at their actual fixture
boundaries; they are not reported as successful validation. Individual owner
results and final integration totals will replace this checkpoint status.

The native Top change has a small demonstrated x86-64 code-size effect in the
existing probe (for example 482 to 478 bytes for linear groups). This is not a
Mini timing result. No physical Mini or current ARM toolchain is available here;
the modified native gate also needs target validation before a hardware speedup
can be claimed.
