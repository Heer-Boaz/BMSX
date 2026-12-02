# Generated JavaScript during incremental marking

Implemented on `feature/a7-gc-construction-20261202`, based on
`70a16adecbd24dcce24d6be745bc6a036367fe3c` (2026-12-02).

## Execution and ownership

`GcHeap.nativeGrantAllowed()` admits `Mark` and `MarkAgain` and rejects `Atomic`.
The existing CPU entry and returning-helper checks remain the admission owners.
The generated region does not add a phase poll to each instruction or internal
link. Its straight spans cannot advance collection: allocations, general calls
and other collecting semantic operations already leave with published registers,
PC and register top.

Generated table and closed-upvalue writes test whether the value is a collector
edge and whether the receiver is black. A proved scalar value removes the edge
test and barrier at emission. Globals use the existing global-root insertion
barrier, which checks the marking phase itself. No reads acquire a GC check.

The returning leaves use the existing collector policy:

- First-pass black receivers return to the changed queue.
- In `MarkAgain`, a strong table without a metatable and a closed upvalue mark
  each new value; the receiver stays black.
- A metatabled table retains the backward barrier so weak reachability remains
  the collector's decision.
- String marks immediately credit the existing RAM epoch-work state.

The leaves do not allocate, walk roots, trace the graph or advance collection.
They therefore do not need to publish the surrounding generated activation.
History admission is separate: a second store may reuse its already-dirtied
payload/tag lanes, but its new reference still runs the appropriate barrier.

`Atomic` denotes a pending final mark, not a concurrent collector. A returning
helper that reaches it cannot resume generated execution. The existing scalar
CPU loop may complete the remaining grant before the runtime/scheduler performs
the final mark with the mutator stopped and published. This change does not add
an immediate mid-grant stop or move final marking into a generated leaf.

No opcode tariffs, allocation pacing, per-write debt or persistent counters were
added. The small common GC emitter only generates a tag test; it creates no
runtime ledger.

## Tests and observed results

The following command ran under the existing kernel cgroup limit of
8,589,934,592 bytes, through `npm run test:exec`:

```sh
unshare --user --map-root-user --mount --cgroup --fork sh -c \
  'mount -t cgroup2 -o ro cgroup2 /sys/fs/cgroup && exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs "$@"' \
  a7-test npm run test:exec -- node --import tsx --test --test-concurrency=1 \
  tests/machine/cpu_compiled_gc.test.ts \
  tests/machine/cpu_compiled_context.test.ts \
  tests/machine/cpu_compiled_tables.test.ts \
  tests/machine/cpu_compiled_table_write.test.ts \
  tests/machine/compiled_history_sequence.test.ts \
  tests/machine/cpu_gc_incremental.test.ts \
  tests/machine/cpu_gc_work.test.ts \
  tests/machine/cpu_compiled_link.test.ts
```

Result: **155 passed, 0 failed, 0 skipped**, 8.48 seconds reported by Node.
The detailed run log is a local scratch artifact, `a7-gc-js-tests.log`.

The 16 new compiled-GC cases call the actual CPU runner and observe calls to
`region.execute`, rather than treating a resident compiled entry as evidence of
execution. They cover:

- Fixed and dynamic string/array overwrites in both mark passes, including two
  successive reference writes to the same storage lane.
- Real collector-produced black receivers; first-pass queue deduplication and
  second-pass forwarding without tracing descendants inside the leaf.
- Weak field and array values that are cleared and reclaimed after the generated
  source registers are cleared.
- History restoration of payloads, receiver color, changed queue and newly marked
  child state; the retained descendant survives subsequent collection.
- Repeated RAM-string writes with no host-only pending string mark credit.
- An actual `NEWT` allocation assist with a dirty moved register prefix. Its warm
  continuation executes generated code in `Mark`/`MarkAgain`; reaching `Atomic`
  with positive remaining budget blocks generated reentry. The resulting graph
  remains reachable after final collection.

The context suite additionally proves generated `SETGL`, `SETSYS` and consecutive
closed `SETUP` reference writes in both mark passes. Existing open-upvalue,
global-bank relocation, faults, allocation recovery, history, links and exact
collector-work tests remained green.

## Independent native-boundary review

Read-only review of the concurrently implemented C++ path covered
`jit/sljit/gc_barrier.cpp`, `context.cpp`, `table.cpp`, `register_cache.cpp`,
`jit/runtime/dispatch.cpp` and `closure_call.cpp`.

The barrier arm preserves live owner/node addresses and caller-clobbered host
cache lanes; it does not publish guest frames. The called collector functions
only mark/enqueue. Ordinary numeric stores have no emitted barrier. Helpers
that can allocate or collect already publish live activations, and both the
builtin leaf return path and the general semantic dispatch retain the Atomic
admission check. No additional entry poll is needed on pure native links under
this ownership contract.

This review is not an ARM performance measurement or a claim that C++ tests ran
in the JS validation above. Native execution and generated-code evidence belong
to the native implementation's separate validation.
