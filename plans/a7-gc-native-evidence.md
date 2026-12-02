# Native incremental-GC restoration

Recorded on 2026-12-02 for `feature/a7-gc-construction-20261202`. The production
cohort is checkpoint `ae8b240898e75eef7e80315dcbf3eff364e68c19`; the additional
allocation-continuity fixture and probe cases are recorded below.

## Scope and admission

The C++ native mutator now executes during `Mark` and `MarkAgain`. `GcHeap::nativeGrantAllowed()` excludes only `Atomic`, matching the JavaScript owner. Existing outer-entry, activation-return and returning-helper checks remain in place. No collector phase, work tariff, weak-table algorithm or allocation policy changed.

This does not introduce an immediate CPU stop at the instruction which reaches `Atomic`. The existing helper boundary declines further generated execution; the CPU can complete a remaining direct grant through scalar execution. The runtime's existing stopped-mutator owner still performs final marking. Pure generated spans and the new write leaves cannot advance the phase themselves.

## Store ownership and generated work

`NativeGcBarrier` records `None`, `Reference` or `Dynamic` at each relevant store.

| Store | Proof and hot check | Returning owner |
| --- | --- | --- |
| Predicted own String field, fixed or dynamic key | No GC code for proved scalar; otherwise source tag when needed and owner color | `GcHeap::writeBlackTableValue` |
| In-capacity array element, fixed or dynamic Integer key | Same edge classification and owner-color check | `GcHeap::writeBlackTableValue` |
| Closed capture | Same edge classification and cell-color check | `GcHeap::writeBlackClosedValue` |
| Ordinary or system global | Same edge classification and live phase check | `GcHeap::markGlobalWrite` |

The exact GC-edge tags are String, Table, Closure and Thread. BuiltinFunction remains scalar. A dynamic field reuses the value tag already loaded for its Nil guard. Table storage still uses the live predicted slot, fixed 16-byte nodes, current key/tag checks and the admitted node pointer.

Context-store specialization deliberately uses only unconditional local type facts (`assumption == 0`). It does not demand a speculative entry type solely to remove a short barrier check. Table stores already require their source proof for existing Nil and array-length effects; their barrier classification reuses that admitted proof. The IR regression retains the independent-entry example in which an otherwise unused global-source type must not add an entry guard.

The emitted cold arms live in `jit/sljit/gc_barrier.cpp`. Only a black-owner or marking-global branch calls its leaf. The field arm saves its live owner and node pointers in existing helper scratch; array temporaries occupy a separate part of that same scratch. The shared native frame does not grow. Caller-clobbered cache lanes are preserved using the existing `spillCall(..., FrameSlots::Unchanged)` contract. The leaf does not publish guest registers or activation frames.

These leaves only mark or enqueue the exact reference/owner. They do not trace roots, allocate, invoke callbacks, step GC or inspect unpublished activations. Allocating semantic helpers continue to publish the live activation before their existing collection/reservation work. Integer/Float ALU, default-NaN control, loop maps, live-frame ownership and direct field addressing are unchanged.

## Collector and history invariants

The existing collector decides the direction of the barrier. A black strong table without a metatable stays black in `MarkAgain` and marks each new referent. Closed captures also forward their exact references in that phase. A first-pass write or a weak/metatabled table instead makes its owner gray and links it into the existing changed queue. Globals mark their new roots using the collector's existing phase/stage rules.

There is no new remembered set, per-write ledger or duplicated collector. Metadata updates use the existing private RAM record ports, including history tracking. String marks credit their work into guest RAM before a checkpoint.

History admission is independent from GC-edge admission. Two stores to the same field or array slot may share the existing history mark, but the second strong `MarkAgain` write must still mark its own new referent. The native regression writes two different white references, compares all RAM bytes with the scalar owner, rewinds, and runs the same native region again. Public global-bank watches retain their existing first-write semantic path; the raw native global fixture admits that page through an ordinary same-value store before testing the subsequent generated write.

## Validation

All commands use the repository's `npm run test:exec` wrapper in the private cgroup namespace, with the unchanged 8 GiB limit and at most two build workers.

The first owning host run passed all five targets:

- `bmsx_native_ir_tests`: all ten value tags, local constant proofs, dynamic sources and no additional context admission proof.
- `bmsx_native_gc_barrier_tests`: 108 combinations covering fixed/dynamic fields and arrays, closed captures, both global banks, `Mark`/`MarkAgain`, weak tables, every reference kind and scalar kinds. Each runs the generated region directly, verifies a live Integer/Float suffix, compares the full RAM result with scalar stores, rewinds, and reruns the same region.
- `bmsx_native_block_table_write_tests`: field prediction, register pressure, array semantics, repeated-history admission and page-crossing restoration.
- `bmsx_cpu_compiled_context_tests`: real CPU global/capture mutation and graph retention, including marking and remarking.
- `bmsx_cpu_table_index_work_tests`: real CPU field mutation and child survival across both incremental phases and the retained scalar Atomic boundary.

That first run completed 5/5 in 2.21 seconds. The broader selection passed
**14/14 on the host in 4.68 seconds** and **14/14 on Cortex-A7 QEMU in 19.52
seconds**. It covers the five suites above plus native register caching,
save-state replay, compiled links, calls, builtin continuity, compiled table
access, GC work, compiled heap operations and the native floating-point
environment. The subsequent complete host build and CTest run passed
**122/122 in 41.94 seconds**. These are test-run durations, not performance
measurements.

`cpu_native_builtin_continuity_test.cpp` adds an actual allocation transition
fixture. A dirty child reference moves into a live register before `NEWT`; the
original source is cleared. A real allocation assist then reaches `Mark`,
`MarkAgain` or `Atomic` using ordinary collector steps and allocation targets,
without forging collector debt. For both incremental phases, the same native
gate resumes and executes the generated store and suffix. For `Atomic`, it
returns with positive grant credit at the exact post-allocation PC before the
suffix. The published dirty child remains live; the existing CPU scalar owner
completes the remaining program. After all source registers are cleared, the
stored edge retains the child and its descendant through sweep. This fixture
passed on both host and Cortex-A7.

The separate Release build with `BMSX_NATIVE_COMPILER_WORKER=ON` was rebuilt
with the new emitter and passed all **three existing compiled-link, native-image
and compiler-worker gates**. These verify the worker's copied inputs and
deferred installation against the same production binding/publication path.
They are separate from the 122-test host result above.

Local logs under `/workspace/scratch/553f35ebbae5/`:

- `a7-gc-host-focused.log`: first five owning suites.
- `a7-gc-host-broad.log`: 14 host suites including allocation continuity.
- `a7-gc-host-all-build.log` and `a7-gc-host-all-tests.log`: complete host build
  and 122 tests.
- `a7-gc-arm-build.log`, `a7-gc-arm-tests.log` and `a7-gc-arm-probe.log`: ARM
  build, 14 tests and the generated-code probe.
- `a7-gc-worker-build.log` and `a7-gc-worker-tests.log`: worker-enabled build and
  three publication/link suites.

The execution prefix remains:

```sh
unshare --user --map-root-user --mount --cgroup --fork sh -c \
  'mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup && exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs "$@"' \
  a7-test npm run test:exec -- <command>
```

Host integration uses `cmake --build build-a7-host --parallel 2` followed by
`ctest --test-dir build-a7-host --output-on-failure`. ARM tests use the configured
`qemu-arm -cpu cortex-a7 -L .../arm-toolchain/usr/arm-linux-gnueabihf` emulator.
The probe command runs `build-a7-arm/bmsx_a7_fast_path_probe` through that same
emulator and gate, with an output directory argument.

## Cortex-A7 generated-code evidence

The existing `a7_fast_path_probe.cpp` now includes Integer, Float, proved-reference and dynamic-source field-store cases. They use the existing perf-map diagnostic to save generated allocations; no production inspection API or runtime counter is added. The reference probes run with a black owner in `MarkAgain` and verify that the exact white child is marked before the region's terminal.

The probe passed. Its allocations were disassembled with the ARM toolchain's
`objdump -D -b binary -m arm -M force-thumb`. Local binary and assembly artifacts
are in `/workspace/scratch/553f35ebbae5/a7-gc-arm-evidence/`. The prior sizes below
are the already recorded runtime-optimization probes; their source programs
and history modes remain unchanged.

| Generated allocation | Before this GC cohort | With this GC cohort |
| --- | ---: | ---: |
| Integer chain | 170 B | 170 B |
| Float chain | 172 B | 172 B |
| Linear chunks | 254 B | 254 B |
| GETFIELD / SETFIELD / GETFIELD, history off | 376 B | 440 B |
| Same field chain, history on | 458 B | 522 B |
| Repeated proved receiver/key writes, history off | 316 B | 442 B |
| Same repeated writes, history on | 398 B | 516 B |
| Independent receiver writes, history off | 322 B | 448 B |
| Same independent writes, history on | 482 B | 608 B |
| Root loop | 192 B | 192 B |
| Preheader loop | 458 B | 458 B |
| Outer native gate entry | 66 B | 66 B |
| Outer native gate return | 16 B | 16 B |
| New proved Integer field store | — | 212 B |
| New proved Float field store | — | 222 B |
| New proved Table-reference field store | — | 264 B |
| New dynamic field store | — | 272 B |

The old field probes carry runtime Integer values without an admitted source
type. Their larger allocations contain the required dynamic reference test;
they do not demonstrate a proved numeric path. The new Integer and Float field
probes have **zero generated GC loads, branches or calls**. Their existing
receiver, key, non-Nil, history and grant semantics remain present. Integer and
Float arithmetic chains retain their allocation sizes. The entry and return
also retain the existing 160-byte local stack frame, state at `sp + 148`, grant
credit at `sp + 152`, and saved FPSCR at `sp + 156`.

A proved reference adds exactly **four hot instructions, 10 bytes**, after the
field's normal validity guards:

```asm
ldrb  r2, [r0, #1]
and.w r2, r2, #3
cmp   r2, #3
beq   cold_reference_write
```

The dynamic field reuses the source tag already loaded for its Nil guard. It
adds **five classification instructions, 10 bytes**, before those color checks:

```asm
subs r2, r2, #5
cmp  r2, #4
bhi  resume_store
cmp  r2, #3
beq  resume_store
```

An Integer or Float takes the first branch after three classification
instructions and performs no owner-color read. BuiltinFunction takes the second
branch. String, Table, Closure and Thread reach the color check. These counts
exclude the field's pre-existing Nil guard, which is not new GC overhead.

The proved-reference field's cold arm is **14 instructions, 38 bytes** in this
probe. It saves the owner and admitted field pointer at `sp + 96` and `sp + 100`,
forms the leaf arguments, loads `state.heap`, subtracts the pinned RAM base from
the owner pointer, calls the shared leaf, restores the two pointers and branches
back to the store. It does not publish an activation, reload the table slot or
repeat key lookup. This probe keeps its source in a saved register; other live
caller-clobbered cache lanes can require the existing `spillCall` saves.

The three C-call adapters occupy 6, 6 and 10 bytes respectively for table, closed
capture and global writes in the ARM binary. They call the existing shared
collector implementation. The 14-instruction generated arm is therefore not a
claim about the entire cost of marking: the collector still performs its
ordinary exact-child mark or owner enqueue, including history-visible metadata
writes and String work credit. Whole-allocation differences also include
constant materialization and branch encoding, so the 212/264/272-byte probe
sizes are not interchangeable with hot instruction counts.

This establishes native execution during both incremental phases, correct
returning mutation barriers and the absence of GC work in proved numeric
stores. It does not measure the earlier SNES Mini construction regression's
wall time. Cortex-A7 QEMU code and correctness evidence is not a hardware
benchmark; the Mini scene needs a fresh measurement after deployment.
