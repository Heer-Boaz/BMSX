# BLua32 redesign baseline (assignment 00)

This directory measures the **current** compiler/guest BIOS. It does not implement
managed records or typed arrays. Their normative language/layout fixtures are in
[`plans/blua32-redesign-layout-fixtures.json`](../../../plans/blua32-redesign-layout-fixtures.json).
The first record/array kernels use today's dynamic Tables; inline-struct accesses
are a separate existing fixed-offset lower bound. Keep that distinction in every
before/after comparison.

## Reproduce from a fresh checkout

Use the committed lockfile (`npm ci`), Node 24, and the repository's unchanged test
runner. Outputs below are new local paths; do not overwrite the committed
reference when testing a candidate. Run timing trials sequentially, with other
builds/profilers stopped.

```sh
mkdir -p /tmp/blua32-00
npm run test:exec -- node tests/benchmarks/blua32_redesign/typecheck.mjs
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/inventory.mjs . /tmp/blua32-00/inventory.json
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/kernels.ts /tmp/blua32-00/kernels.json
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/run.ts /tmp/blua32-00/world.json
for trial in 1 2 3; do
  npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/run.ts /tmp/blua32-00/world-host-$trial.json host
done
```

Inventory reads `git ls-files`, including staged additions, and hashes actual file
contents. Stage new consumer sources before refreshing it. A new unclassified
cart fails discovery. All Lua files, all test-source owners, the native superset
and reverse import closure remain visible even if a literal heuristic misses a
Lua fragment. The existing `cpu_values_manual/cart.lua` parse error is retained,
not filtered out. Header `baseCommit` identifies HEAD; this assignment's own new
probe sources are committed together with the report, and production inputs are
unchanged from that HEAD.

Every CPU probe compiles its source and actual firmware closure at O3/debug in
that fresh process, boots the established cartlib harness, then runs the delimited
guest program. `WORLD_CPU_SETUP` excludes GPU setup; world modules themselves are
production code. Source SHA256 is taken **after** fixture expansion/key substitution.
The setup phase is distinct from measured operations. Results are asserted;
timeout, fault, missing anchor, missed phase or unreconciled ledger fails the run.
No host writes to object colors, roots, table slots or GC state are used.

### Cold production builds and real hardware ticks

The focused typecheck reports imported pre-existing diagnostics separately; it
requires zero diagnostics in the new benchmark owners and is not a full-project
green gate.

The store must be absent for `empty-store` mode. Each target has a new Node
process. For the archived comparison, build the BIOS once in each trial store,
then compile Pietious with that prepared BIOS; the cartridge artifact itself must
not be reused. Do not mix an empty-store cart build (which also compiles the BIOS)
with those archived full-build timings.

```sh
for trial in 1 2 3; do
  npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/build.mts system /tmp/blua32-00/trial-$trial/store /tmp/blua32-00/trial-$trial/output /tmp/blua32-00/system-$trial.json
  npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/build.mts pietious /tmp/blua32-00/trial-$trial/store /tmp/blua32-00/trial-$trial/output /tmp/blua32-00/pietious-$trial.json prepared-bios
done
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/build.mts runtime_bench /tmp/blua32-00/runtime-store /tmp/blua32-00/runtime-output /tmp/blua32-00/runtime-build.json
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/frames.ts /tmp/blua32-00/runtime-output/system/bmsx-bios.debug.rom /tmp/blua32-00/runtime-output/runtime_bench.debug.rom /tmp/blua32-00/frames.json
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/roms.ts /tmp/blua32-00/trial-1/output/system/bmsx-bios.debug.rom /tmp/blua32-00/trial-1/output/pietious.debug.rom /tmp/blua32-00/roms.json
```

The frame route boots the ordinary production BIOS/cart, uses physical keyboard
input, and services the existing scheduler/GPU/audio protocols. It records exactly
16 PCRTC edges after world/512 construction has reached an update. This is a
separate workload from the CPU fixture. Scheduler CPU charge includes guest wait
costs; it is not the instruction-retirement count. A tick with no completed
simulation update is observed throughput, not automatically a missed hardware
deadline. Software VRAM command/readback time is separate from scheduler time;
there is no host scanout, window swap, audio sink or mobile performance claim.
Failed boot/readiness writes failure context and returns nonzero. Run three fresh
processes when making host-time comparisons; a single run establishes counters
and validates this bounded recipe only.

### Linux environment used for assignment 00

The existing workspace had a kernel 8 GiB cgroup but an unmounted `/sys/fs/cgroup`.
Expose that **real existing** cgroup in an unprivileged user/mount namespace; then
run the unchanged approved runner:

```sh
unshare --user --map-root-user --mount --cgroup bash -c \
  'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' \
  bmsx-tests npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/kernels.ts /tmp/blua32-00/kernels.json
```

`stat -f -c %t /sys/fs/cgroup` inside that namespace is `63677270` (cgroup2),
`memory.max` is `8589934592`; the runner verifies the cap. This does not create
fake control files, disable checks or enlarge memory. A normal host with mounted
cgroups uses the plain commands above. On Windows use the prescribed
`scripts/test-windows.ps1` runner; the environment sampler currently targets the
Linux reference host. Native/browser/mobile execution remains a later explicitly
reported integration gate.

## What the observer counts

`observe.ts` uses existing CPU hooks, decoded images, source ranges, software
stack readers and RAM. It changes no production API or guest state. Its hook
flushes at each CPU grant boundary, and asserts that measured cycles equal
consumed grant cycles. Each phase's physical allocator ledger must close exactly:

`end occupied - begin occupied = allocated - freed + resized bytes`.

- `raw` includes marker instructions. `instructions`/`cycles` remove only the
  marker source lines. All source categories are mutually exclusive and partition
  that remainder. Source costs are **not inclusive** callee time. GC policy,
  barriers and capture helpers can execute without starting an epoch.
- `staticSourceBytes` includes all emitted instructions attributed to that source
  phase, including cold branches. Shared function bodies belong to their lexical
  definition. `executedCodeBytes` is the distinct executed footprint, not an
  allocation size. Whole system/cart text bytes are separate.
- Per-function `entries` count actual entry-PC hits (inlined calls have no entry).
  Opcode counts and source-attributed costs remain available even when calls are
  inlined. The report names needed root/barrier behavior per kernel.
- Physical `allocations` count fresh allocator chunks, `resizes` in-place changes,
  and `frees` released chunks. Constructor origins are the nearest non-kernel
  source in the ordinary software/inlined call stack. Objects and **initial**
  backings are counted at inventory publication; their bytes are actual chunk
  sizes. Tables have hash/array backings, Threads have a stack backing. Later
  backing growth belongs to the allocation/resize ledger, not the initial census.
- Array slot visits include nil slots. Two hash-tag loads form one visited hash
  node. `referenceTagsInLiveTableSlots` includes weak/ROM-string tags; it is not a
  count of distinct strong references. `referenceMarkAttempts` includes already
  marked objects; RAM strings, capture cells and open capture slots have separate
  actual marker counters. `fixedFrameRootEntries` counts fixed frame-map entries,
  not all global/open-tuple roots.
- `objectPops` counts admitted gray-head visits. `rescans` counts a repeated pop
  of the same queue index within one epoch; resuming a partial slot frontier is
  not another pop. Captures marked directly are separately reported. Sweep visits
  are actual object-header reads. No unique-address claim is made for reused
  backing storage.
- Epoch starts are actual phase 0→1 writes; completions are 5→0 writes. Trigger
  stacks and classified source paths are recorded. The source/line/opcode/PC
  anchor manifest must contain every required anchor. `full_epochs` and policy
  work credits are not used as cycle or collection counters.
- `hostProfiledMs` includes all instruction observer overhead. Only the separate
  `host` route supplies fresh-process unobserved timing. Both use the TS
  interpreter, 1,000,000-cycle grants and at most 2,000 grants. This grant horizon
  is not a PCRTC/VBlank deadline.

Build phase heap/RSS samples and V8 heap-space census are unforced snapshots.
They do not identify retained IR objects; that ownership census remains C8 work.
Guest logical/physical heap, live-set after full collection and reclaimed bytes
are independently measured by the world probe. Never substitute host V8 GC for
guest collection, or compare old review percentages to a different workload.

The frozen data, exact results, current exceptions and next assignment are in
[`plans/blua32-redesign-reports/00.md`](../../../plans/blua32-redesign-reports/00.md).
