# blua32 redesign reference probes (00, R1 and R2)

This directory retains the assignment-00 Table and published R1 record sources,
and measures the complete R2 array/Buffer transition through the ordinary
compiler and guest BIOS. R2 includes its concrete typed u32 prerequisite; the
remaining general L1 work is not started. Final acceptance and publication
status are recorded in the R2 report and validation manifest. The normative
language/layout fixtures are in
[`plans/blua32-redesign-layout-fixtures.json`](../../../plans/blua32-redesign-layout-fixtures.json).
`kernels-table.lua` is byte-for-byte the original `573e333502073c295e62ef3f09c10a12d8241858`
kernel source (SHA256 `d517b8a62ee602cb2ce59d326b9f77d5e4e70126da8d9fe6a60b97c08dcef667`).
`kernels-records.lua` preserves the R1 `kernels.lua` source byte for byte from
`a764ad10daa1904660784e01639d1b2cbd35d811` (SHA256
`ce8ca48e117d37bb9e068e9b95eeff00dfe057d2a61c47b268fb51e152443b29`).
The current `kernels.lua` keeps those records and replaces the scalar/reference
lanes with actual `array<i32>` and `array<leaf>` objects. Collision, Table growth
and dynamic lookup remain Table operations. The large Table used to keep a mark
epoch active is deliberately retained as the same collector-pressure workload.
Inline raw-struct accesses remain their separate fixed-offset lower bound.

| Variant argument | Source | Purpose |
| --- | --- | --- |
| `array` (current default) | `kernels.lua` | R2 candidate with actual typed arrays |
| `record` | `kernels-records.lua` | Preserved R1 source on the selected runtime |
| `table` | `kernels-table.lua` | Table control with the same retained-object observations |
| `table-original` | `kernels-table.lua` | Frozen Table source without the added observations |

## Reproduce from a fresh checkout

Use the committed lockfile (`npm ci`), Node 24, and the repository's unchanged test
runner. Outputs below are new local paths; do not overwrite the committed
reference when testing a candidate. Run timing trials sequentially, with other
builds/profilers stopped.

```sh
mkdir -p /tmp/blua32-r2
npm run test:exec -- node tests/benchmarks/blua32_redesign/typecheck.mjs
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/inventory.mjs . /tmp/blua32-r2/inventory.json
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/kernels.ts /tmp/blua32-r2/kernels.json array
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/run.ts /tmp/blua32-r2/world.json
for trial in 1 2 3; do
  npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/run.ts /tmp/blua32-r2/world-host-$trial.json host
done
```

The kernel driver accepts the four explicit variants above. `array`, `record`
and `table` add the same raw BSS address observation after
the allocating-RHS constructor and inside the coroutine before its yield. The
original containing Table and coroutine-local Table were eligible for scalar
replacement, so their original phases did not necessarily allocate those objects.
The observations retain the actual heap allocations on both sides; a raw BSS
address adds no GC root. The `table-original` variant adds no observation and
reproduces the frozen source after collision-key substitution.
The output includes the variant, original and expanded source hashes and both
observation flags. All 21 phases and 22 result checks
remain present. R1's dynamic-hit phase uses a separate Table created during setup,
because managed records do not permit dynamic field lookup. The array variant
additionally asserts Array14/header/stride, allocation-free access, no Table
dispatch, no reference barrier for a scalar store, observed reference-array
edges and an accounted scalar-array object visit.

```sh
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/kernels.ts /tmp/blua32-r2/record-control.json record
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/kernels.ts /tmp/blua32-r2/table-retained.json table
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/kernels.ts /tmp/blua32-r2/table-original.json table-original
```

A `record` or Table run on R2 is a same-runtime control. The paired R2 baseline
uses the published R1 compiler/BIOS at `a764ad10`, its record source and the
observer matching that firmware. Run its driver with `record` explicitly and
write the result as the reference directory's `kernels.json`. The historical
R1 comparison uses the `573e333` compiler/BIOS and the retained Table source.
The current observer requires `gc_managed_trace` anchors and must not be copied
unchanged into older BIOS checkouts. Preserve each reference's exact harness
diff and source hashes; do not present a same-runtime control as a before/after
compiler or firmware measurement.

Inventory reads `git ls-files`, including staged additions, and hashes actual file
contents. Stage new consumer sources before refreshing it. A new unclassified
cart fails discovery. All Lua files, all test-source owners, the native superset
and reverse import closure remain visible even if a literal heuristic misses a
Lua fragment. The existing `cpu_values_manual/cart.lua` parse error is retained,
not filtered out. Header `baseCommit` identifies HEAD and source hashes identify
the actual probe inputs. Keep any measurement-only reference-checkout diff with
its results; the frozen assignment-00 data continues to describe its original
production sources.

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
  npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/build.mts system /tmp/blua32-r2/trial-$trial/store /tmp/blua32-r2/trial-$trial/output /tmp/blua32-r2/system-$trial.json
  npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/build.mts pietious /tmp/blua32-r2/trial-$trial/store /tmp/blua32-r2/trial-$trial/output /tmp/blua32-r2/pietious-$trial.json prepared-bios
done
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/build.mts runtime_bench /tmp/blua32-r2/runtime-store /tmp/blua32-r2/runtime-output /tmp/blua32-r2/runtime-build.json
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/frames.ts /tmp/blua32-r2/runtime-output/system/bmsx-bios.debug.rom /tmp/blua32-r2/runtime-output/runtime_bench.debug.rom /tmp/blua32-r2/frames.json
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/roms.ts /tmp/blua32-r2/trial-1/output/system/bmsx-bios.debug.rom /tmp/blua32-r2/trial-1/output/pietious.debug.rom /tmp/blua32-r2/roms.json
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

### Complete production gameplay oracles

Use the committed oracle entrypoint with the actual built production ROMs:

```sh
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/oracles.mts /tmp/blua32-r2/runtime-output/system/bmsx-bios.debug.rom /tmp/blua32-r2/runtime-output/runtime_bench.debug.rom /tmp/blua32-r2/oracles.json
```

The three cases cover 16, 128 and 512 rows. Each performs all 256 updates in
world/draw, world/no-draw, plain and plain/restart routes and compares every
authored row field and checksum. The guest observes the published registry at
the existing mutation boundary; it keeps the registry-identity assertion.
The driver uses existing `TestRun` options for a workload-specific 14,000-tick,
300-CPU-second case horizon and a 20-minute host wall limit. Each 512-row run has
up to 3,000 ticks; four such runs cannot fit the old generic 3,000-tick case
horizon. The Lua suite declares its per-size phase-cycle budgets explicitly.
Use exactly the same harness limits for the paired reference and candidate. These complete
oracles are separate from the frozen assignment-00 performance gates and 16-tick
frame measurement. Their result event records cycles/ticks before the runner
resets the reused machine for the next case.

### Linux workspace and the unchanged bounded runner

The existing workspace had a kernel 8 GiB cgroup but an unmounted `/sys/fs/cgroup`.
Expose that **real existing** cgroup in an unprivileged user/mount namespace; then
run the unchanged approved runner:

```sh
unshare --user --map-root-user --mount --cgroup bash -c \
  'mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec "$@"' \
  bmsx-tests npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/kernels.ts /tmp/blua32-r2/kernels.json array
```

`stat -f -c %t /sys/fs/cgroup` inside that namespace is `63677270` (cgroup2),
`memory.max` is `8589934592`; the runner verifies the cap. This does not create
fake control files, disable checks or enlarge memory. A normal host with mounted
cgroups uses the plain commands above. On Windows use the prescribed
`scripts/test-windows.ps1` runner; the environment sampler currently targets the
Linux reference host. Native execution, browser compilation and save/replay use
their owning R2 integration suites and reports. The timing probes here establish
no mobile-hardware result.

## Buffer construction and resize

`buffers.lua` exercises scalar, reference and inline-struct Buffers through their
public constructors and `buffer.resize`, including old aliases, copied prefixes,
initialized tails, post-resize accesses and full collection. The driver uses the
same instruction and physical allocator observer as the array probes. It asserts
all 14 result words and writes full phase ledgers.

```sh
npm run test:exec -- node --import tsx tests/benchmarks/blua32_redesign/buffers.ts /tmp/blua32-r2/buffers.json
npm run test:exec -- node tests/benchmarks/blua32_redesign/compare-buffers.mjs /tmp/blua32-r2/buffers.json /tmp/blua32-r2/buffer-comparison.json
```

The additional comparison checks the measured public contract: one record and
one array per constructor, exactly one new array per resize, no in-place resize
or Table path, allocation-free access, ordinary reference barriers and collector
visits. Its cycle figures are observations, not newly chosen acceptance ceilings.
The original 153 array/production budget checks in `compare-r2.mjs` remain binding
and unchanged. Fault atomicity, reentrant argument effects, unsigned conversion
limits, suspended roots and native/browser/replay parity have separate owning
suites recorded in the component reports.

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
  Managed records and arrays have one body and no backing. For a record,
  `declaredBodyBytes` is its immutable descriptor charge; for an array it is
  `alignUp(16 + length * stride, 8)`, not the descriptor's fixed bodybytes16.
  `objectBytes` remains the physical chunk size including allocator/object
  administration. The allocating-RHS record phase
  asserts three bodies, three allocations, 72 declared bytes and zero backings.
- Table array-slot visits include nil slots. Two hash-tag loads form one visited hash
  node. `referenceTagsInLiveTableSlots` includes weak/ROM-string tags; it is not a
  count of distinct strong references. `referenceMarkAttempts` includes already
  marked objects; RAM strings, capture cells and open capture slots have separate
  actual marker counters. `fixedFrameRootEntries` counts fixed frame-map entries,
  not all global/open-tuple roots.
  The current shared `gc_managed_trace` descriptor load distinguishes record and
  array work. It separately counts `recordEdges`/`arrayEdges`, payload reads and
  dynamic Value tag reads. `recordEdges + recordValueTagWords` and
  `arrayEdges + arrayValueTagWords` are their respective scanned-word charges.
  Scalar fields/elements contribute no reference-edge scans. `arrayObjectPops`
  and `scalarArrayPops` record actual gray-queue admissions, so an array with no
  edges still incurs its object visit. The current managed-tracer anchors are
  mandatory; older reference checkouts use their own matching anchors. Record
  and array tags also count in live Table reference slots.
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

The frozen assignment-00 data remains in
[`00.md`](../../../plans/blua32-redesign-reports/00.md). Published R1 results are in
[`R1.md`](../../../plans/blua32-redesign-reports/R1.md). Current R2 results,
exceptions and outstanding acceptance/publication work are recorded in
[`R2.md`](../../../plans/blua32-redesign-reports/R2.md).

## Historical paired R1 acceptance comparison

Keep the fresh assignment-00 reference and candidate runs in separate directories.
Each contains `world.json`, `kernels.json`, `world-host-1.json` through
`world-host-3.json`, `system-1.json` through `system-3.json`, and
`pietious-1.json` through `pietious-3.json`. The R1 directory additionally contains
`frames.json` and `oracles.json`. Run the paired build and host trials sequentially
with all other compilers, profilers and test jobs stopped.

```sh
npm run test:exec -- node tests/benchmarks/blua32_redesign/compare-r1.mjs /tmp/blua32-reference /tmp/blua32-r1 /tmp/blua32-r1-comparison.json
```

This writes the measured comparison, including failed checks, and fails if any
binding R1 budget is missed. It checks the fixed world cycle/instruction/heap
limits, real record/body/backing counts, retained-object kernel code contributions,
three-trial cold-build medians (Lua, complete target build and peak RSS at most
110% of the fresh reference), host/observed result agreement, production ticks,
and the complete gameplay oracles. Host execution medians are reported separately
from instrumented observer time. The frozen assignment-00 JSON remains unchanged.

## Paired R2 acceptance comparison

Use separate fresh R1 and R2 directories, here `/tmp/blua32-r1` and
`/tmp/blua32-r2`. Each contains `world.json`, `kernels.json`,
`world-host-1.json` through `world-host-3.json`, `system-1.json` through
`system-3.json`, and `pietious-1.json` through `pietious-3.json`. R1's primary
kernel result must have variant `record`; R2's must have variant `array`.
The candidate additionally supplies `frames.json` and `oracles.json` from its
ordinary built production ROMs. Rebuild the BIOS and cartridge together for the
current format; no historical image decoder or ABI-version switch is involved.

```sh
npm run test:exec -- node tests/benchmarks/blua32_redesign/compare-r2.mjs /tmp/blua32-r1 /tmp/blua32-r2 /tmp/blua32-r2-comparison.json
```

The comparator retains the assignment-00 world cycle/instruction/heap budgets
and compares the array access kernels with fresh R1. Each world/512 construction
and reconstruction must publish 1,536 record bodies and 514 array bodies: 512
eight-i32 history arrays plus the two mode arrays (empty rows and 512 string
references in world mode). The record bodies remain `512 * (40 + 24 + 32)` bytes;
the array bodies are `512 * 48 + 16 + 16 + 512 * 4` bytes. Their backings must be
zero. The paired inventory must remove 514 Tables and 512 initial Table backings.
These are assertions against actual guest publication/allocator observations,
not estimates substituted for measured heap usage.

The comparison also requires all kernel results, ordinary array tracing,
observed/unobserved world agreement, the 16 production PCRTC ticks and all three
gameplay oracles. For both System and Pietious, the median of three fresh trials
for Lua compilation, complete target build and peak RSS must stay at most 110%
of R1. Run those timing trials sequentially with other builds, tests and profilers
stopped. The comparator records failing checks and exits nonzero if any binding
gate fails; a report or intermediate checkpoint does not replace that acceptance.
