# A7 native fast path: implementation and verification

The latest [runtime ownership follow-up](a7-runtime-ownership.md) records the
compiler-owned constructor templates, native local execution state, inline
memory grouping and independent execution tests. See that report for its
current implementation and validation status.

## Original delivery and current follow-ups

The original feature branch was `feature/a7-native-fast-path-20261202`, based on
`37fe22e16d45fbcb97f7632d4bb6f7b9ddc5aa1b`. A fresh fetch on 2026-12-02
confirmed that `master` still had that head at the original delivery. The later
grant/heap follow-up records its own newer basis and branch. Master is not modified.

The target is `docs/plans/a7-native-fast-path.md`, with the user's explicit
refinements: rewind observes published CPU states, UI installation/pause waits
for a display boundary, and equal instruction progress after each tiny grant
is not an interpreter/JIT requirement. Lua values, effects, faults and
consistent published state remain required.

The [grant and heap contract follow-up](a7-grant-heap-contracts.md) applies
that tiny-grant decision to the remaining C++ gates and both generated
backends. It also removes internal heap byte layout from cross-backend
parity while preserving guest-visible effects and table mappings. Ordinary
`pairs`/`next` have no ordering guarantee. The
scheduler's queued-time and GC clock policies are outside that change:
host speed must not choose a different emulated console budget.

An interrupted executor lost the earlier local commits before publication.
Retained agent patches and summaries restored the implementation on the same
basis. These are new commits, not recovered old Git objects. All validation
below was repeated on the restored source. The first recovery checkpoint was
published as `0d97e771b44793322a465ce1d6b82166f36bb3c2`; a fresh fetch confirmed
its complete tree matched the reviewed local tree exactly.

The implementation work is complete. One numerical goal remains unmet:
the full safe field-hit sequence is 21 Thumb-2 instructions from the live slot
load through the value-word load, rather than the handover's six to eight.
The measurement report explains the scope and the retained checks. Physical
Cortex-A7 throughput has not been measured; the ARM tests execute under QEMU.
See [A7 measurements](a7-native-fast-path-measurements.md).

The later [GC and construction follow-up](a7-gc-construction.md) supersedes the
original phase-wide scalar fallback. Physical Mini construction measurements
showed that incremental marking spans several frames. Native/JS execution now
continues during both mark passes with typed reference barriers; the existing
stopped final-mark owner remains unchanged. Historical validation below describes
the original checkpoint; fresh follow-up evidence is linked from that plan.

## Plan coverage

| Owner/requirement | Implementation and evidence |
| --- | --- |
| One hash-node format | The selected baseline already has one 16-byte layout. C++ and TS agree; obsolete narrow/wide and stride consumers are absent. |
| Flat own-field cost | A receiver's live own String value costs the opcode base, including cold/stale prediction recovery. Actual absent/inherited lookup and cold hash mutation pay one fixed eight-cycle charge. Table size and collision depth do not change that tariff. |
| Inline live prediction | C++ dispatch, TS switch, SLJIT and JS regions check the live signed slot as unsigned against count, key identity/tag and non-nil value. Metatable results never train the receiver's cell. |
| One cold semantic owner | Generated misses leave through the shared interpreter resolver. Duplicate native hash walkers, returning hash-mutator helpers and obsolete read-plan variants are removed. |
| RAM access | A fresh RAM record address is normalized at admission; node fields reuse the admitted address. Actual String/closure/table address domains remain intact. |
| Data stores and history | Table/array and closed-upvalue writes preserve record-history dirtiness without code-word watches. Typed non-reference stores emit no GC barrier; possible references use the collector's existing color/mark owners. A straddling node marks both history groups/pages. Generic memory writes and supported public/mirrored global banks retain their code-watch contract. |
| Collector admission | Native/JS grants continue during Mark and MarkAgain with narrow returning barriers. Only Atomic declines generated admission; allocating helpers retain publication and recheck admission. Final marking remains owned by the stopped mutator. |
| Native ABI and numeric cache | Words, tags and RAM remain pinned. State/budget live in the entry frame. Proved Integer and Float values remain in GPR/FPR caches; fixed field reads reserve R0–R2, retaining R3 for a live value. |
| Bounded grants and publication | Positive credit admits at most 64 source instructions with their complete charge. Every group has a guarded cold resume entry; positive local edges retain proven live registers. Prefix-sized admission and the separate private/public-entry flags are removed. Calls, returns, faults and exhausted groups publish their actual PC/top. |
| JS regions and invalidation | Definition/constant facts eliminate repeated Integer type dispatch. Long spans split at semantic roots or the fixed 64-instruction bound. Distant writes and newly demanded interior entries retire the complete overlapping source owner. |
| Rewind/snapshot | CPU capture/restore rejects an active grant. Runtime snapshot rejection precedes RAM/device/history mutation. Settled mid-frame checkpoints remain supported. |
| UI pause and Hot Resume | Running UI operations wait for the display boundary without forcing extra guest progress. Build/install remain queued and serialized, while boundary waiting releases the mutation queue. Cancellation, changed media and unfinished history review are handled. |
| Stopped-frame liveness | A published debugger/fault stop with pending physical work cannot reach the requested boundary. Both an immediate and a later stop end waiting with explicit admission rejection, preserving RAM, CPU, clock and budgets. |
| Machine traceback | Console/guest tracebacks remain on the existing cold exception/call publication path. No instruction observer or per-opcode PC store is added. Cold resume guards use their own source PC; only a genuinely taken local edge can inherit an executed predecessor PC. |

An invalid initial receiver faults before semantic lookup admission, at the
opcode's base cost. The eight-cycle charge describes admitted lookup/assignment
work, not every possible type fault. Allocation, growth, census and GC retain
their separate bounded work accounting.

## Decisions correcting assumptions in the handover

**Canonical values are not all RAM offsets.** Literal strings can belong to
ROM or a cartridge. Masking every guest payload into main RAM would change
semantics. The optimization is at the actual RAM consumer boundary.

**Tiny grants do not require interpreter-prefix progress.** The current
follow-up uses the existing bounded compiler groups as actual resume points.
A positive grant admits the complete group; negative credit ends it before
another group starts. Publishing guarded entries removes the old private-entry
special case and avoids a forced scalar suffix on resume. This supersedes the
original private-chunk/admission design described in historical measurements.

**A cache miss is not necessarily semantic guest work.** A stale/untrained
hint that resolves to the receiver's own live String field has the same price
as a trained hit. This keeps recording/replay independent of host feedback
while avoiding per-node pricing.

**History must respect the allocator's actual alignment.** Hash backing is
eight-byte aligned, so a 16-byte node can straddle write-watch groups and
archive pages. The emitted history path marks both where necessary; the
allocator and all its consumers do not need a new alignment contract.

**Snapshot publication and video admission are different boundaries.**
A blanket vblank-only rule for generic CPU mutations or rewind would reject
legitimate settled mid-frame operations. Image installation and requested UI
pause use the stricter display contract. A frozen incomplete frontier is
rejected instead of retaining an unreachable asynchronous waiter.

**Standalone tracebacks do not require hot bookkeeping.** Fault exits carry
the failing instruction PC; caller frames carry their call-site PCs. A pause
sample describes the published resume location. These contracts preserve the
machine feature without flushing the native cache per opcode.

**Typecheck integration:** the private presented framebuffer now retains its
actual `ArrayBuffer` type through `borrowPresentedPixels()`. This fixes the
existing TypeScript 6 `ImageData` incompatibility without a pixel copy, cast,
new allocation or runtime fallback.

## Original delivery validation (historical)

These results describe the original A7 checkpoint. The current grant/heap
branch has its own [verification report](a7-grant-heap-contracts.md#verification);
the original full-suite and ARM runs are not claimed as rerun for that follow-up.

All tests use the repository runner and its actual 8 GiB cgroup limit.
The sandbox needed the existing cgroup2 hierarchy exposed read-only inside a
private user/mount/cgroup namespace. The limit was not changed.

| Check | Result |
| --- | --- |
| Full TypeScript machine suite | 1,787 cases: 1,758 pass, 29 optional native-runner cases skipped in the default invocation; all 29 are exercised by the additional runner-enabled checks below. |
| Full host CTest, native enabled | 120/120 pass. |
| Runner-enabled machine checks | 84/84 pass, zero skips, with all four native runner paths set. |
| Variable-grant semantic comparisons | 7/7 pass, zero skips: 180 warmed execution pairs across five explicit grant schedules, compared at return or published fault. |
| Native compiler worker enabled | Compiled links, native image code and worker publication: 3/3 pass. |
| ARMv7/Thumb-2 under Cortex-A7 QEMU | 19/19 owning suites pass: 13 field/cache/grant/GC/snapshot suites and six memory/word/ROM/CALL/RET/builtin suites. |
| ARM executable-code probe | Five cases pass: Integer chain, Float chain, private linear chunks, history-off fields and history-on fields. |
| Affected UI/Hot Resume/transport consumers | 338/338 pass. The final stopped-frontier fix then passes all 57 direct owning tests: 35 Hot Resume/hostframe and 22 runtime timing. |
| GC allocation-pressure conformance | Eight guest cases, both backend pairs: 8,959 allocation boundaries each, including restore during a live collection. |
| Table iteration conformance | Ten guest cases pass across C++ and TS, including continuation after an actual save-state restore. |
| Runtime replay/host rewind/libretro | Cross-core observations match for both TS interpreter and JS; native replay, host rewind, paused restore, menu pause and rewind ABI pass. |
| TypeScript project checks | Machine, Lua toolchain, ROM packer and IDE pass. |
| Source hygiene | `git diff --check` passes; deleted stride/cost/probe names have no remaining machine or test consumers. |

The additional native-runner audit found and fixed an actual scalar tariff
mismatch: C++ rejected a nil array slot merely because it had a metatable,
while TS/native used the existing proof that `__newindex` was absent. The C++
array admission now uses that same proof. A regression covers absence, a live
non-nil method and a method cleared by weak GC. The previously divergent O3
weak-reference program now has identical results and total work charges.

The seven optional generated-region tests previously demanded identical PC,
registers and budget after every grant from 1 through 100. They now deliberately
run five schedules to a return or published fault and compare raw results,
partial writes, heap/upvalue effects and precise fault information. Fresh
warmed pairs avoid carrying a previous fault/halt into the next input. This
retains semantic coverage without reinstating the rejected tiny-grant contract.

The table-iteration entry used the existing bundled conformance runner via
`npm run test:exec`; the sandbox denies the standalone `tsx` CLI's optional
IPC listener. The test entry and the 8 GiB gate are unchanged.

For 10,000 ActionEffect operations, trigger/activity guest cycles are
8,070,024 / 3,420,024 without tracing, 8,330,024 / 3,940,024 unselected, and
10,110,024 / 7,460,024 recorded. The measured recorder deltas are 1,780,000
and 3,520,000; the existing overhead ceilings remain enforced.

### Reproduce the sandbox test gate

```sh
unshare --user --map-root-user --mount --cgroup --fork sh -c '
  mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup &&
  exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs "$@"
' a7-test npm test -- tests/machine/a7_fast_path.test.ts
```

The same prefix is used for `npm run test:machine` and
`npm run test:exec -- ctest --test-dir BUILD_DIRECTORY --output-on-failure`.
The kernel limit reported by `memory.max` is `8589934592` bytes.
